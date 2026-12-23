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

/** The script with a probe in front of `showLine`: records whether the window titled `title` is visible, then runs `action`. */
function probed(script, showLine, title, action) {
  const file = path.join(tmp, `probe-${++probes}.txt`);
  const probe = `Add-Type -Namespace WlfProbe -Name U -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
'@
$probeTimer = New-Object System.Windows.Forms.Timer
$probeTimer.Interval = 1500
$probeTimer.Add_Tick({
  $probeTimer.Stop()
  $h = [WlfProbe.U]::FindWindow([NullString]::Value, ${psq(title)})
  [System.IO.File]::WriteAllText(${psq(file)}, "found=$($h -ne [IntPtr]::Zero) visible=$([WlfProbe.U]::IsWindowVisible($h))")
  ${action}
})
$probeTimer.Start()
`;
  const i = script.indexOf(showLine);
  assert.ok(i > 0, `the script shows its window with: ${showLine}`);
  return { script: script.slice(0, i) + probe + script.slice(i), file, read: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : 'the window never appeared') };
}
const clickButton = text => `$b = [WlfProbe.U]::FindWindowEx($h, [IntPtr]::Zero, 'Button', ${psq(text)})
  if ($b -eq [IntPtr]::Zero) { [void][WlfProbe.U]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) } else { [void][WlfProbe.U]::PostMessage($b, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) }`;

test('Windows: the menu window is visible, and its buttons work (Check status clicked)', { skip }, () => {
  const title = 'WLF test menu';
  const p = probed(psScripts.menu(title, 'What would you like to do?', ['Install the mod', 'Remove the mod', 'Check status', 'Open settings', 'Quit']),
    '[void]$f.ShowDialog()', title, 'foreach ($c in $p.Controls) { if ($c.Text -eq \'Check status\') { $c.PerformClick() } }');
  const r = runPs(p.script, { timeout: 60000 });
  assert.equal(p.read(), 'found=True visible=True');
  assert.ok(r.ok, r.err);
  assert.equal(r.out.split(/\r?\n/).pop(), '3', 'the third button (Check status) was chosen');
});

test('Windows: message boxes are visible; OK and OK/Cancel give the answer clicked', { skip }, () => {
  const info = probed(psScripts.box('WLF test info', 'The mod is installed.', 'OK', 'Information'), '$r = [System.Windows.Forms.MessageBox]', 'WLF test info', clickButton('OK'));
  let r = runPs(info.script, { timeout: 60000 });
  assert.equal(info.read(), 'found=True visible=True');
  assert.equal(r.out, 'OK', r.err);
  const confirm = probed(psScripts.box('WLF test confirm', 'Install the mod?', 'OKCancel', 'Question'), '$r = [System.Windows.Forms.MessageBox]', 'WLF test confirm', clickButton('OK'));
  r = runPs(confirm.script, { timeout: 60000 });
  assert.equal(confirm.read(), 'found=True visible=True');
  assert.equal(r.out, 'OK', r.err);
  const cancel = probed(psScripts.box('WLF test cancel', 'Install the mod?', 'OKCancel', 'Question'), '$r = [System.Windows.Forms.MessageBox]', 'WLF test cancel', clickButton('Cancel'));
  r = runPs(cancel.script, { timeout: 60000 });
  assert.equal(r.out, 'Cancel', r.err);
});

test('Windows: the "please wait" window is visible, started as the program starts it (hidden PowerShell, no console window)', { skip }, () => {
  const p = probed(psScripts.busy('Installing the mod... this takes about a minute.'), '[void]$f.ShowDialog()', 'World League Football mod', '$f.Close()');
  const r = spawnSync('powershell.exe', [...PS_ARGS, psEncoded(p.script)], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(p.read(), 'found=True visible=True');
  assert.equal(r.status, 0, r.stderr);
});

test('Windows: the notification script runs (notification-area balloon), with no errors', { skip }, () => {
  const r = spawnSync('powershell.exe', [...NOTIFY_PS_ARGS, psEncoded(windowsNotifyScript('World League Football mod: mod not applied', "This version of the game has changed in a way the mod doesn't recognise yet. The game started without the mod.", 1))],
    { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  // PowerShell may report progress records on its error stream (CLIXML); only error records count.
  assert.ok(!/S="Error"|Exception|CategoryInfo/.test(r.stderr || ''), r.stderr);
});

test('Windows (for the record): without the invisible first window, is the menu hidden?', { skip }, () => {
  const title = 'WLF test menu raw';
  const raw = psScripts.menu(title, 'x', ['A', 'B']).replace(/\$first = [\s\S]*?\$first\.Dispose\(\)\n/, '');
  assert.ok(!raw.includes('$first'));
  const p = probed(raw, '[void]$f.ShowDialog()', title, '$f.Close()');
  runPs(p.script, { timeout: 60000 });
  console.log(`# without the first-window step, the menu window: ${p.read()}`);
});
