// Windows only (skipped elsewhere): the program's PowerShell dialogs and notification, run exactly as the program runs them.
//
// Each dialog script gets a small probe in front of the line that shows the window: a timer that, once the window is up, asks Windows
// whether the window is really visible (PowerShell is started hidden, and Windows may apply that to the first window it shows), then
// clicks a button the way a player would. Every run has a time limit, so a dialog that never appears fails the test instead of
// hanging it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runPs, psScripts, PS_ARGS } from '../src/app/ui.mjs';
import { windowsNotifyScript, NOTIFY_PS_ARGS, psEncoded } from '../src/app/notify.mjs';

const WIN = process.platform === 'win32';
const skip = WIN ? false : 'Windows only';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wlf-win-'));
const psq = s => `'${String(s).replace(/'/g, "''")}'`;
let probes = 0;

/**
 * The script with a probe in front of `showLine`: finds this PowerShell's own window with that title (or window class), records
 * whether Windows shows it and whether PowerShell has a console window, then runs `action` ($h is the window).
 */
function probed(script, showLine, { title = null, cls = null }, action) {
  const file = path.join(tmp, `probe-${++probes}.txt`);
  const arg = v => (v === null ? '[NullString]::Value' : psq(v));
  const probe = `Add-Type -Namespace WlfProbe -Name U -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
public static IntPtr FindOwn(string cls, string title) {
  uint me = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
  IntPtr h = IntPtr.Zero;
  while ((h = FindWindowEx(IntPtr.Zero, h, cls, title)) != IntPtr.Zero) {
    uint pid; GetWindowThreadProcessId(h, out pid);
    if (pid == me && IsWindowVisible(h)) return h;
  }
  h = IntPtr.Zero;
  while ((h = FindWindowEx(IntPtr.Zero, h, cls, title)) != IntPtr.Zero) { uint pid; GetWindowThreadProcessId(h, out pid); if (pid == me) return h; }
  return IntPtr.Zero;
}
'@
$probeTimer = New-Object System.Windows.Forms.Timer
$probeTimer.Interval = 1500
$probeTimer.Add_Tick({
  $probeTimer.Stop()
  $h = [WlfProbe.U]::FindOwn(${arg(cls)}, ${arg(title)})
  $c = [WlfProbe.U]::GetConsoleWindow()
  [System.IO.File]::WriteAllText(${psq(file)}, "found=$($h -ne [IntPtr]::Zero) visible=$([WlfProbe.U]::IsWindowVisible($h)) console=$($c -ne [IntPtr]::Zero -and [WlfProbe.U]::IsWindowVisible($c))")
  if ($h -eq [IntPtr]::Zero) { [System.Windows.Forms.Application]::Exit(); [Environment]::Exit(9) }
  ${action}
})
$probeTimer.Start()
`;
  const k = script.indexOf(showLine);
  assert.ok(k > 0, `the script shows its window with: ${showLine}`);
  return { script: script.slice(0, k) + probe + script.slice(k), file, read: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'the probe never ran') };
}
const SHOWN = 'found=True visible=True console=False';
const clickButton = text => `$b = [WlfProbe.U]::FindWindowEx($h, [IntPtr]::Zero, 'Button', ${psq(text)})
  if ($b -eq [IntPtr]::Zero) { [void][WlfProbe.U]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) } else { [void][WlfProbe.U]::PostMessage($b, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) }`;

test('Windows: the menu window is visible, and its buttons work (Check status clicked)', { skip }, () => {
  const title = 'WLF test menu';
  const p = probed(psScripts.menu(title, 'What would you like to do?', ['Install the mod', 'Remove the mod', 'Check status', 'Open settings', 'Quit']),
    '[void]$f.ShowDialog()', { title }, 'foreach ($c in $p.Controls) { if ($c.Text -eq \'Check status\') { $c.PerformClick() } }');
  const r = runPs(p.script, { timeout: 60000 });
  assert.equal(p.read(), SHOWN);
  assert.ok(r.ok, r.err);
  assert.equal(r.out.split(/\r?\n/).pop(), '3', 'the third button (Check status) was chosen');
});

test('Windows: message boxes are visible; OK and OK/Cancel give the answer clicked', { skip }, () => {
  const info = probed(psScripts.box('WLF test info', 'The mod is installed.', 'OK', 'Information'), '$r = [System.Windows.Forms.MessageBox]', { title: 'WLF test info' }, clickButton('OK'));
  let r = runPs(info.script, { timeout: 60000 });
  assert.equal(info.read(), SHOWN);
  assert.equal(r.out, 'OK', r.err);
  const confirm = probed(psScripts.box('WLF test confirm', 'Install the mod?', 'OKCancel', 'Question'), '$r = [System.Windows.Forms.MessageBox]', { title: 'WLF test confirm' }, clickButton('OK'));
  r = runPs(confirm.script, { timeout: 60000 });
  assert.equal(confirm.read(), SHOWN);
  assert.equal(r.out, 'OK', r.err);
  const cancel = probed(psScripts.box('WLF test cancel', 'Install the mod?', 'OKCancel', 'Question'), '$r = [System.Windows.Forms.MessageBox]', { title: 'WLF test cancel' }, clickButton('Cancel'));
  r = runPs(cancel.script, { timeout: 60000 });
  assert.equal(r.out, 'Cancel', r.err);
});

test('Windows: the "please wait" window is visible, started as the program starts it (hidden PowerShell, no console window)', { skip }, () => {
  const p = probed(psScripts.busy('Installing the mod... this takes about a minute.'), '[void]$f.ShowDialog()', { title: 'World League Football mod' }, '$f.Close()');
  const r = spawnSync('powershell.exe', [...PS_ARGS, psEncoded(p.script)], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(p.read(), SHOWN);
  assert.equal(r.status, 0, r.stderr);
});

test('Windows: the notification script runs (notification-area balloon), with no errors', { skip }, () => {
  const r = spawnSync('powershell.exe', [...NOTIFY_PS_ARGS, psEncoded(windowsNotifyScript('World League Football mod: mod not applied', "This version of the game has changed in a way the mod doesn't recognise yet. The game started without the mod.", 1))],
    { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  // PowerShell may report progress records on its error stream (CLIXML); only error records count.
  assert.ok(!/S="Error"|Exception|CategoryInfo/.test(r.stderr || ''), r.stderr);
});

test('Windows: the folder picker (shown when the game is not found) is visible; closing it gives no folder', { skip }, () => {
  const p = probed(psScripts.pickFolder('Choose the World League Football folder'), 'if ($d.ShowDialog($owner)', { cls: '#32770' }, '[void][WlfProbe.U]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)');
  const r = runPs(p.script, { timeout: 60000 });
  assert.equal(p.read(), SHOWN);
  assert.equal(r.out, '', r.err);
});

test('Windows (for the record): without the first "show window" call and the re-show, is the menu hidden?', { skip }, () => {
  const title = 'WLF test menu raw';
  const raw = psScripts.menu(title, 'x', ['A', 'B']).replace('[void][WlfMod.Win]::ShowWindow($owner.Handle, 0)\n', '').replace(/\$f\.Add_Shown\(\{[^\n]*\n/, '');
  assert.ok(!raw.includes('ShowWindow($owner.Handle') && !raw.includes('Add_Shown'), 'both steps removed');
  const p = probed(raw, '[void]$f.ShowDialog()', { title }, '$f.Close()');
  runPs(p.script, { timeout: 60000 });
  console.log(`# without them, the menu window: ${p.read()}`);
});
