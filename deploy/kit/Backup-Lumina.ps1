<#
.SYNOPSIS
  Backs up the Lumina Stock database (pg_dump, custom format).
  Runs every night as a scheduled task (created by the installer), and before every update.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\LuminaStock\Backup-Lumina.ps1

.NOTES
  Restore a backup into the (empty or existing) database with:
    "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" -h localhost -U postgres -d lumina_stock --clean --if-exists <file>.dump
#>
param(
    [string]$InstallRoot = 'C:\LuminaStock',
    [string]$BackupRoot  = 'C:\LuminaStockData\Backups',
    [string]$Reason      = 'Daily',
    [int]$KeepDays       = 30
)
$ErrorActionPreference = 'Stop'

$settings = @{}
foreach ($line in Get-Content (Join-Path $InstallRoot 'lumina.env')) {
    $i = $line.IndexOf('=')
    if ($i -gt 0 -and -not $line.TrimStart().StartsWith('#')) { $settings[$line.Substring(0, $i).Trim()] = $line.Substring($i + 1).Trim() }
}

$pgDump = Get-ChildItem (Join-Path $env:ProgramFiles 'PostgreSQL\*\bin\pg_dump.exe') -ErrorAction SilentlyContinue |
          Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1
if (-not $pgDump) { throw 'pg_dump.exe not found (PostgreSQL bin folder).' }

New-Item -ItemType Directory -Force -Path $BackupRoot | Out-Null
$file = Join-Path $BackupRoot ("lumina-{0}-{1}.dump" -f $Reason, (Get-Date -Format 'yyyyMMdd-HHmm'))

$env:PGPASSWORD = $settings['DB_PASSWORD']
try {
    & $pgDump.FullName -h $settings['DB_HOST'] -p $settings['DB_PORT'] -U $settings['DB_USER'] -Fc -f $file $settings['DB_NAME']
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed (exit $LASTEXITCODE)." }
} finally { Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue }

# License file (C:\ProgramData\LuminaStock), so a restored PC has it too.
if ($settings['LICENSE_DIR'] -and (Test-Path $settings['LICENSE_DIR'])) {
    & robocopy $settings['LICENSE_DIR'] (Join-Path $BackupRoot 'License') /MIR /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
}

Get-ChildItem $BackupRoot -Filter 'lumina-*.dump' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) -and $_.Name -notlike '*PreUpdate*' } |
    Remove-Item -Force

Write-Host "Backup written: $file"
