// Simple dialogs for the menu, using what each system already has (nothing to install):
//   Windows: PowerShell with Windows Forms (built into Windows 10 and 11): a small window with buttons, message boxes, a folder picker.
//   Linux:   kdialog (KDE, Steam Deck desktop mode) or zenity (GNOME and most others); a text menu when run from a terminal.
// WLF_MOD_UI=tty|kdialog|zenity|powershell forces one (tests use tty with piped input).
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import readline from 'node:readline';
import { helperEnv, psEncoded } from './notify.mjs';

const has = cmd => { try { execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }); return true; } catch { return false; } };

export function chooseBackend(env = process.env) {
  if (['tty', 'kdialog', 'zenity', 'powershell'].includes(env.WLF_MOD_UI)) return env.WLF_MOD_UI;
  if (process.platform === 'win32') return 'powershell';
  if (process.stdin.isTTY && process.stdout.isTTY) return 'tty';
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return null;
  const kde = /kde|plasma/i.test(`${env.XDG_CURRENT_DESKTOP || ''} ${env.DESKTOP_SESSION || ''}`);
  for (const b of kde ? ['kdialog', 'zenity'] : ['zenity', 'kdialog']) if (has(b)) return b;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Text (a terminal, or piped input in tests)

function ttyUI() {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const lines = [];
  let waiting = null, closed = false;
  rl.on('line', l => { if (waiting) { const w = waiting; waiting = null; w(l); } else lines.push(l); });
  rl.on('close', () => { closed = true; if (waiting) { const w = waiting; waiting = null; w(null); } });
  const ask = q => { process.stdout.write(q); return lines.length ? Promise.resolve(lines.shift()) : closed ? Promise.resolve(null) : new Promise(r => { waiting = r; }); };
  const say = (title, text) => process.stdout.write(`\n== ${title} ==\n${text}\n`);
  return {
    kind: 'tty',
    async menu(title, text, options) {
      say(title, text);
      options.forEach((o, i) => process.stdout.write(`  ${i + 1}. ${o}\n`));
      for (;;) {
        const a = await ask(`Choose 1-${options.length}: `);
        if (a === null) return null;
        const n = Number(a.trim());
        if (Number.isInteger(n) && n >= 1 && n <= options.length) return n - 1;
      }
    },
    async info(title, text) { say(title, text); },
    async error(title, text) { say(title, text); },
    async confirm(title, text) { say(title, text); const a = await ask('Continue? (y/n): '); return !!a && /^y/i.test(a.trim()); },
    async pickFolder(title) { const a = await ask(`${title}\nFolder: `); return a && a.trim() ? a.trim() : null; },
    busy(text) { process.stdout.write(`\n${text}\n`); return () => {}; },
    close() { rl.close(); },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// kdialog and zenity

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', env: helperEnv() });
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
}

function kdialogUI() {
  const t = title => ['--title', title];
  return {
    kind: 'kdialog',
    async menu(title, text, options) { const r = run('kdialog', [...t(title), '--menu', text, ...options.flatMap((o, i) => [String(i + 1), o])]); return r.ok && r.out ? Number(r.out) - 1 : null; },
    async info(title, text) { run('kdialog', [...t(title), '--msgbox', text]); },
    async error(title, text) { run('kdialog', [...t(title), '--error', text]); },
    async confirm(title, text) { return run('kdialog', [...t(title), '--yesno', text]).ok; },
    async pickFolder(title) { const r = run('kdialog', [...t(title), '--getexistingdirectory', process.env.HOME || '/']); return r.ok && r.out ? r.out : null; },
    busy(text) { return background('kdialog', ['--title', 'World League Football mod', '--passivepopup', text, '90']); },
    close() {},
  };
}

function zenityUI() {
  const t = title => ['--title', title, '--width', '520'];
  return {
    kind: 'zenity',
    async menu(title, text, options) {
      const r = run('zenity', ['--list', ...t(title), '--height', '360', '--text', text, '--column', 'n', '--column', 'Choose', '--hide-column', '1', '--print-column', '1', '--hide-header',
        ...options.flatMap((o, i) => [String(i + 1), o])]);
      return r.ok && r.out ? Number(r.out.split('|')[0]) - 1 : null;
    },
    async info(title, text) { run('zenity', ['--info', '--no-markup', ...t(title), '--text', text]); },
    async error(title, text) { run('zenity', ['--error', '--no-markup', ...t(title), '--text', text]); },
    async confirm(title, text) { return run('zenity', ['--question', '--no-markup', ...t(title), '--text', text]).ok; },
    async pickFolder(title) { const r = run('zenity', ['--file-selection', '--directory', '--title', title]); return r.ok && r.out ? r.out : null; },
    busy(text) { return background('zenity', ['--progress', '--pulsate', '--no-cancel', '--title', 'World League Football mod', '--text', text, '--width', '420']); },
    close() {},
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Windows: PowerShell + Windows Forms

const ps = s => `'${String(s).replace(/'/g, "''")}'`;
export const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-EncodedCommand'];
/**
 * Runs a PowerShell script and returns its output. PowerShell is started hidden, so no console window appears beside the dialogs.
 * Windows hands that "hidden" start-up state to the first "show window" call the process makes, whatever window it is for; without
 * care the menu itself would stay invisible. So every script makes that first call itself, on a hidden helper window (PS_HEAD),
 * and each form shows itself again once it is up. Dialogs are kept above other windows, so they never open behind the game.
 */
export function runPs(script, { timeout } = {}) {
  const r = spawnSync('powershell.exe', [...PS_ARGS, psEncoded(script)], { encoding: 'utf8', windowsHide: true, ...(timeout ? { timeout } : {}) });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), error: r.error };
}
const PS_HEAD = `$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace WlfMod -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true; $owner.ShowInTaskbar = $false
[void][WlfMod.Win]::ShowWindow($owner.Handle, 0)
`;
/** For a form: once it is up, show it for certain and bring it to the front. */
const SHOW_FORM = '$f.Add_Shown({ [void][WlfMod.Win]::ShowWindow($f.Handle, 5); $f.Activate() })';

/** The PowerShell scripts behind each dialog (exported for the Windows tests, which run them exactly as the program does). */
export const psScripts = {
  box: (title, text, buttons, icon) => `${PS_HEAD}$r = [System.Windows.Forms.MessageBox]::Show($owner, ${ps(text)}, ${ps(title)}, '${buttons}', '${icon}')
Write-Output $r`,
  menu: (title, text, options) => {
    const buttons = options.map((o, i) => `$b = New-Object System.Windows.Forms.Button
$b.Text = ${ps(o)}; $b.Width = 300; $b.Height = 36; $b.Margin = New-Object System.Windows.Forms.Padding(6)
$b.Add_Click({ $script:choice = ${i + 1}; $f.Close() })
$p.Controls.Add($b)`).join('\n');
    return `${PS_HEAD}$script:choice = 0
$f = New-Object System.Windows.Forms.Form
$f.Text = ${ps(title)}; $f.StartPosition = 'CenterScreen'; $f.AutoSize = $true; $f.AutoSizeMode = 'GrowAndShrink'; $f.TopMost = $true
$f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false; $f.Padding = New-Object System.Windows.Forms.Padding(10)
${SHOW_FORM}
$p = New-Object System.Windows.Forms.FlowLayoutPanel
$p.FlowDirection = 'TopDown'; $p.AutoSize = $true; $p.AutoSizeMode = 'GrowAndShrink'
$l = New-Object System.Windows.Forms.Label
$l.Text = ${ps(text)}; $l.AutoSize = $true; $l.MaximumSize = New-Object System.Drawing.Size(320, 0); $l.Margin = New-Object System.Windows.Forms.Padding(6, 6, 6, 12)
$p.Controls.Add($l)
${buttons}
$f.Controls.Add($p)
[void]$f.ShowDialog()
Write-Output $script:choice`;
  },
  pickFolder: title => `${PS_HEAD}$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = ${ps(title)}
if ($d.ShowDialog($owner) -eq 'OK') { Write-Output $d.SelectedPath }`,
  busy: text => `${PS_HEAD}$f = New-Object System.Windows.Forms.Form
$f.Text = 'World League Football mod'; $f.StartPosition = 'CenterScreen'; $f.Width = 420; $f.Height = 140; $f.FormBorderStyle = 'FixedDialog'; $f.ControlBox = $false; $f.TopMost = $true
$l = New-Object System.Windows.Forms.Label; $l.Text = ${ps(text)}; $l.Dock = 'Fill'; $l.TextAlign = 'MiddleCenter'
$f.Controls.Add($l)
${SHOW_FORM}
[void]$f.ShowDialog()`,
};

function powershellUI() {
  return {
    kind: 'powershell',
    async menu(title, text, options) {
      const r = runPs(psScripts.menu(title, text, options));
      const n = Number(r.out.split(/\r?\n/).pop());
      return r.ok && n >= 1 ? n - 1 : null;
    },
    async info(title, text) { runPs(psScripts.box(title, text, 'OK', 'Information')); },
    async error(title, text) { runPs(psScripts.box(title, text, 'OK', 'Warning')); },
    async confirm(title, text) { return runPs(psScripts.box(title, text, 'OKCancel', 'Question')).out === 'OK'; },
    async pickFolder(title) {
      const r = runPs(psScripts.pickFolder(title));
      return r.ok && r.out ? r.out : null;
    },
    busy(text) { return background('powershell.exe', [...PS_ARGS, psEncoded(psScripts.busy(text))], { hide: true }); },
    close() {},
  };
}

/** A "please wait" window in the background; returns a function that closes it. */
function background(cmd, args, { hide = false } = {}) {
  try {
    const c = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'], env: helperEnv(), windowsHide: hide });
    c.on('error', () => {});
    return () => { try { c.stdin.end(); c.kill(); } catch { /* gone */ } };
  } catch { return () => {}; }
}

export function openUI(backend = chooseBackend()) {
  if (backend === 'tty') return ttyUI();
  if (backend === 'kdialog') return kdialogUI();
  if (backend === 'zenity') return zenityUI();
  if (backend === 'powershell') return powershellUI();
  return null;
}
