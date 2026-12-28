import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// The helper must be running outside the installed folder before we quit. No paths are
// interpolated into shell code. Keep the old copy until the replacement starts.
const windows = String.raw`
$ErrorActionPreference = 'Stop';
$work = $env:ALOUD_WORK;
$app = $env:ALOUD_DEST;
$old = [IO.Path]::Combine($work, 'previous');
$next = [IO.Path]::Combine($work, 'Aloud-win32-x64');
$exe = [IO.Path]::Combine($app, 'Aloud.exe');
$parent = Get-Process -Id $env:ALOUD_PARENT;
[IO.File]::WriteAllText([IO.Path]::Combine($work, 'ready'), '');
if (!$parent.WaitForExit(30000) -or !(Test-Path -LiteralPath ([IO.Path]::Combine($work, 'apply')))) { exit 1 };
function Start-Aloud {
  $process = [Diagnostics.ProcessStartInfo]::new($exe);
  $process.WorkingDirectory = $app;
  $process.UseShellExecute = $false;
  [Diagnostics.Process]::Start($process)
};
try {
  for ($i=0; ; $i++) {
    try { [IO.Directory]::Move($app, $old); break }
    catch { if ($i -ge 50) { throw }; Start-Sleep -Milliseconds 200 }
  };
  [IO.Directory]::Move($next, $app);
  $child = Start-Aloud;
  if ($child.WaitForExit(4000) -and $child.ExitCode -ne 0) { throw 'Startup failed' }
} catch {
  if ([IO.Directory]::Exists($old)) {
    if ([IO.Directory]::Exists($app)) { [IO.Directory]::Move($app, $next) };
    [IO.Directory]::Move($old, $app)
  };
  $env:ALOUD_UPDATE_FAILED = '1';
  Start-Aloud | Out-Null
};
if ([IO.Path]::GetDirectoryName($work) -eq [IO.Path]::GetDirectoryName($app) -and
    [IO.Path]::GetFileName($work) -cmatch '^\.aloud-update-[A-Za-z0-9]{6}$') {
  Remove-Item -LiteralPath $work -Recurse -Force
}
`

const mac = `
set -eu
work="$ALOUD_WORK"
app="$ALOUD_DEST"
old="$work/previous"
next="$work/Aloud.app"
touch "$work/ready"
i=0
while kill -0 "$ALOUD_PARENT" 2>/dev/null; do
  i=$((i+1))
  [ "$i" -lt 300 ] || exit 1
  sleep 0.1
done
[ -f "$work/apply" ] || exit 1
launch() {
  "$app/Contents/MacOS/Aloud" &
  child=$!
  sleep 4
  kill -0 "$child" 2>/dev/null || wait "$child"
}
if ! mv "$app" "$old" || ! mv "$next" "$app" || ! launch; then
  if [ -d "$old" ]; then
    if [ -d "$app" ]; then mv "$app" "$next"; fi
    mv "$old" "$app"
  fi
  export ALOUD_UPDATE_FAILED=1
  launch
fi
[ "$(dirname "$work")" = "$(dirname "$app")" ] || exit 1
case "$(basename "$work")" in .aloud-update-??????) rm -rf "$work" ;; esac
`

export async function swap(work: string, destination: string, signal: AbortSignal) {
  const win = process.platform === 'win32'
  const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
  const helper = spawn(
    win ? path.join(system, 'cmd.exe') : '/bin/sh',
    win
      ? [
          '/d',
          '/c',
          path.join(system, 'WindowsPowerShell/v1.0/powershell.exe'),
          '-NoProfile',
          '-NonInteractive',
          '-WindowStyle',
          'Hidden',
          '-Command',
          windows.replace(/[\r\n]+/g, ' '),
        ]
      : ['-c', mac],
    {
      // Detached PowerShell needs a console host. cmd receives a single constant command.
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      cwd: path.dirname(work),
      env: { ...process.env, ALOUD_WORK: work, ALOUD_DEST: destination, ALOUD_PARENT: String(process.pid) },
    },
  )
  await once(helper, 'spawn')
  try {
    for (let i = 0; i < 100 && helper.exitCode === null; i++) {
      await delay(100, undefined, { signal })
      if (
        await access(path.join(work, 'ready')).then(
          () => true,
          () => false,
        )
      ) {
        await writeFile(path.join(work, 'apply'), '', { flag: 'wx' })
        helper.unref()
        return
      }
    }
    throw new Error('Installer did not start')
  } catch (error) {
    helper.kill()
    throw error
  }
}
