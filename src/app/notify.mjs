// A desktop notification that never blocks: started in the background and forgotten.
//   Windows: a notification-area balloon (PowerShell + Windows Forms, built into Windows 10/11), shown as a toast.
//   Linux:   notify-send, else kdialog --passivepopup, else zenity --notification.
// WLF_MOD_NOTIFY=<program> replaces all of this (tests): it is run as <program> <title> <message>.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

/** The environment for helper programs: without Steam's library overrides, which are meant for the game. */
export function helperEnv(env = process.env) {
  const e = { ...env };
  delete e.LD_PRELOAD;
  delete e.LD_LIBRARY_PATH;
  if (process.platform === 'linux' && !e.DBUS_SESSION_BUS_ADDRESS && typeof process.getuid === 'function') {
    const bus = `/run/user/${process.getuid()}/bus`;
    if (fs.existsSync(bus)) e.DBUS_SESSION_BUS_ADDRESS = `unix:path=${bus}`;
  }
  return e;
}

/** PowerShell script text, passed as -EncodedCommand (UTF-16LE base64) so no quoting can break it. */
export function psEncoded(script) { return Buffer.from(script, 'utf16le').toString('base64'); }
const psString = s => `'${String(s).replace(/'/g, "''")}'`;

function startDetached(cmd, args) {
  try {
    const c = spawn(cmd, args, { detached: true, stdio: 'ignore', env: helperEnv(), windowsHide: true });
    c.on('error', () => {});
    c.unref();
    return true;
  } catch { return false; }
}

/** The Windows notification: a balloon from the notification area (shown as a toast on Windows 10/11), kept for `seconds`. */
export function windowsNotifyScript(title, message, seconds = 25) {
  return [
    "$ProgressPreference = 'SilentlyContinue'",
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$n = New-Object System.Windows.Forms.NotifyIcon',
    '$n.Icon = [System.Drawing.SystemIcons]::Warning',
    `$n.Text = ${psString(title.slice(0, 63))}`,
    '$n.Visible = $true',
    `$n.ShowBalloonTip(20000, ${psString(title)}, ${psString(message)}, [System.Windows.Forms.ToolTipIcon]::Warning)`,
    `Start-Sleep -Seconds ${Number(seconds)}`,
    '$n.Dispose()',
  ].join('\n');
}
export const NOTIFY_PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand'];

export function notify(title, message) {
  const custom = process.env.WLF_MOD_NOTIFY;
  if (custom) return startDetached(custom, [title, message]);
  if (process.platform === 'win32') return startDetached('powershell.exe', [...NOTIFY_PS_ARGS, psEncoded(windowsNotifyScript(title, message))]);
  // Linux: the first notifier that exists. (`sh -c` tries each in turn, in the background.)
  const sh = 'command -v notify-send >/dev/null 2>&1 && exec notify-send -a "World League Football mod" -u critical "$1" "$2"; '
    + 'command -v kdialog >/dev/null 2>&1 && exec kdialog --title "$1" --passivepopup "$2" 30; '
    + 'command -v zenity >/dev/null 2>&1 && exec zenity --notification --text="$1: $2"; exit 1';
  return startDetached('sh', ['-c', sh, 'wlf-notify', title, message]);
}
