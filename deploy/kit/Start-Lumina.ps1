<#
.SYNOPSIS
  Runs the Lumina Stock server and restarts it if it stops.
  Started at Windows startup by the scheduled task "Lumina Stock" (created by the installer).

.DESCRIPTION
  Reads the settings from <InstallRoot>\lumina.env (KEY=VALUE lines), then runs
  node app\server.js. Output goes to <InstallRoot>\logs\server.log (previous run: server.log.1).
#>
param([string]$InstallRoot = 'C:\LuminaStock')
$ErrorActionPreference = 'Stop'

$node    = Join-Path $InstallRoot 'node\node.exe'
$appDir  = Join-Path $InstallRoot 'app'
$envFile = Join-Path $InstallRoot 'lumina.env'
$logDir  = Join-Path $InstallRoot 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

foreach ($line in Get-Content $envFile) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $i = $t.IndexOf('=')
    if ($i -gt 0) { [Environment]::SetEnvironmentVariable($t.Substring(0, $i).Trim(), $t.Substring($i + 1).Trim(), 'Process') }
}
$env:NODE_ENV = 'production'
$env:HOSTNAME = '0.0.0.0'
$env:NEXT_TELEMETRY_DISABLED = '1'
if (-not $env:PORT) { $env:PORT = '3000' }

while ($true) {
    $log = Join-Path $logDir 'server.log'
    $err = Join-Path $logDir 'server-error.log'
    foreach ($f in $log, $err) { if (Test-Path $f) { Move-Item $f "$f.1" -Force } }
    Add-Content (Join-Path $logDir 'starts.log') "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') starting on port $env:PORT"
    $p = Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory $appDir -NoNewWindow -PassThru -Wait `
                       -RedirectStandardOutput $log -RedirectStandardError $err
    Add-Content (Join-Path $logDir 'starts.log') "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') stopped (exit code $($p.ExitCode)), restarting in 5 s"
    Start-Sleep -Seconds 5
}
