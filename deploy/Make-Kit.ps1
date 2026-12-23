<#
.SYNOPSIS
  One-click offline kit for Lumina Stock. Run by Make-Kit.cmd (double-click).

.DESCRIPTION
  Run on the development PC (Windows, Node.js + npm, internet only for packages).
  Each run makes a NEW folder <KitRoot>\LuminaKit_<date>_<time> (an old kit is never
  overwritten), plus <kit>.zip next to it, and opens the folder. The kit contains:

    Install.cmd                double-click on the shop PC (asks for administrator rights)
    Install-LuminaKit.ps1      the installer (questions, PostgreSQL, Node.js, database, service, backups)
    Reset-AdminPassword.cmd    new temporary password for the store owner
    Start-Lumina.ps1           keeps the Lumina server running (Windows scheduled task at startup)
    Backup-Lumina.ps1          nightly / pre-update database backup
    README.txt, version.txt
    app\                       the built website (Next.js standalone server)
    tools\                     database schema tool (Prisma) and store/owner setup
    desktop\                   Lumina-Stock-Desktop-Setup-<version>.exe: the Windows app (also for counter PCs)
    installers\                offline installers (reused between kits, never needed on the shop PC's internet):
                                 postgresql-17.x-x-windows-x64.exe  (PostgreSQL 17, EDB Windows installer)
                                 node-v22.x.x-win-x64.zip           (Node.js, downloaded automatically if missing)

  Installers are taken from deploy\installers if it has them, otherwise from the newest
  earlier kit in KitRoot that has them, so they only have to be downloaded once.

.EXAMPLE
  .\deploy\Make-Kit.ps1
  .\deploy\Make-Kit.ps1 -KitRoot E:\ -NoZip
#>
[CmdletBinding()]
param(
    [string]$KitRoot = 'D:\',
    [switch]$NoZip,
    # Always run "npm ci" (otherwise only when package-lock.json changed).
    [switch]$CleanNpm,
    # Port the website uses on the shop PC (the installer can change it).
    [int]$Port = 3000,
    # Leave out the desktop app (desktop\ in the kit); the website then opens in the browser.
    [switch]$NoDesktop
)
$ErrorActionPreference = 'Stop'
$deploy = $PSScriptRoot
$repo   = Split-Path $deploy -Parent
$kitSrc = Join-Path $deploy 'kit'

function Step([string]$t) { Write-Host "`n== $t" -ForegroundColor Cyan }
# npm / next print warnings on stderr, which Windows PowerShell treats as errors: show them, judge by exit code.
function Invoke-Native([string]$Exe, [string[]]$Arguments, [string]$WorkDir = $repo) {
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $WorkDir
    try { & $Exe @Arguments 2>&1 | ForEach-Object { "$_" } | Out-Host } finally { Pop-Location; $ErrorActionPreference = $saved }
    if ($LASTEXITCODE -ne 0) { throw "'$Exe $($Arguments -join ' ')' failed (exit code $LASTEXITCODE)" }
}
function Test-HasInstallers([string]$Folder) {
    (Test-Path $Folder -PathType Container) -and
        @(Get-ChildItem $Folder -File -ErrorAction SilentlyContinue |
          Where-Object { $_.Name -like 'postgresql-*.exe' -or $_.Name -like 'node-v*-win-x64.zip' }).Count -gt 0
}

foreach ($tool in 'node', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool was not found. Install Node.js 20 or newer on this PC first." }
}
$npm = (Get-Command 'npm.cmd' -ErrorAction SilentlyContinue).Source
if (-not $npm) { $npm = (Get-Command 'npm').Source }
$nodeVersion = (& node -v).Trim()

$stamp  = Get-Date -Format 'yyyy-MM-dd_HHmm'
$output = Join-Path $KitRoot "LuminaKit_$stamp"
if (Test-Path $output) { $output = Join-Path $KitRoot ('LuminaKit_' + (Get-Date -Format 'yyyy-MM-dd_HHmmss')) }

$installersFrom = $null
$own = Join-Path $deploy 'installers'
if (Test-HasInstallers $own) {
    $installersFrom = $own
} else {
    $installersFrom = Get-ChildItem $KitRoot -Directory -Filter 'LuminaKit*' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        ForEach-Object { Join-Path $_.FullName 'installers' } |
        Where-Object { Test-HasInstallers $_ } |
        Select-Object -First 1
}

Write-Host 'Lumina Stock - make a new offline installation kit' -ForegroundColor Cyan
Write-Host "  Kit folder : $output"
Write-Host "  Node.js    : $nodeVersion"
if ($installersFrom) { Write-Host "  Installers : $installersFrom" } else { Write-Host '  Installers : none found yet (see the end of this run)' -ForegroundColor Yellow }
$started = Get-Date

# ---------------------------------------------------------------- 1. packages
Step '1/6 Packages'
$lock = Join-Path $repo 'package-lock.json'
$installedLock = Join-Path $repo 'node_modules\.package-lock.json'
$needNpm = $CleanNpm -or -not (Test-Path $installedLock) -or ((Get-Item $lock).LastWriteTime -gt (Get-Item $installedLock).LastWriteTime)
if ($needNpm) { Invoke-Native $npm @('ci', '--no-audit', '--no-fund') } else { Write-Host '   node_modules is up to date (use -CleanNpm to reinstall).' }

# ---------------------------------------------------------------- 2. build
Step '2/6 Building the website (a few minutes)'
$standalone = Join-Path $repo '.next\standalone'
if (Test-Path $standalone) { Remove-Item $standalone -Recurse -Force }
# Route types left by "npm run dev" (.next\dev) or an older build (.next\types) still list
# pages that were removed since, and the type check of the build fails on them. The build
# makes them again; only the build cache stays.
foreach ($stale in '.next\dev', '.next\types') {
    $p = Join-Path $repo $stale
    if (-not (Test-Path $p)) { continue }
    try { Remove-Item $p -Recurse -Force -ErrorAction Stop }
    catch { throw "Could not delete $p. Stop 'npm run dev' (and close VS Code) and run Make-Kit again." }
}
# Process-only variables: the shop build is self-contained and never sees the cloud URLs.
# NEXT_PUBLIC_* values are fixed into the build here.
$buildEnv = @{
    LUMINA_STANDALONE      = '1'
    NEXT_PUBLIC_APP_URL    = "http://localhost:$Port"
    NEXT_PUBLIC_APP_DOMAIN = 'localhost'
    NEXT_TELEMETRY_DISABLED = '1'
}
$savedEnv = @{}
foreach ($k in $buildEnv.Keys) { $savedEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process'); [Environment]::SetEnvironmentVariable($k, $buildEnv[$k], 'Process') }
try {
    Invoke-Native $npm @('run', 'build')
} finally {
    foreach ($k in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($k, $savedEnv[$k], 'Process') }
}
if (-not (Test-Path (Join-Path $standalone 'server.js'))) { throw 'The build did not produce .next\standalone\server.js.' }

# ---------------------------------------------------------------- 3. assemble
Step "3/6 Writing the kit to $output"
New-Item -ItemType Directory -Force -Path $output | Out-Null
$app = Join-Path $output 'app'
& robocopy $standalone $app /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying the website failed (robocopy exit $LASTEXITCODE)." }
& robocopy (Join-Path $repo '.next\static') (Join-Path $app '.next\static') /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying .next\static failed (robocopy exit $LASTEXITCODE)." }
& robocopy (Join-Path $repo 'public') (Join-Path $app 'public') /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying public failed (robocopy exit $LASTEXITCODE)." }
# Next.js copies this PC's .env / .env.production into the standalone folder. They hold the
# cloud database password and must never go to a customer. The shop PC gets its own settings.
Get-ChildItem $app -Force -Filter '.env*' | Remove-Item -Force
if (-not (Get-ChildItem (Join-Path $app 'node_modules\.prisma\client') -Filter 'query_engine-windows*.node' -ErrorAction SilentlyContinue)) {
    throw 'The Windows Prisma engine is missing from the build (node_modules\.prisma\client\query_engine-windows.dll.node).'
}

Copy-Item (Join-Path $kitSrc 'Install.cmd'), (Join-Path $kitSrc 'Reset-AdminPassword.cmd'),
          (Join-Path $kitSrc 'Install-LuminaKit.ps1'), (Join-Path $kitSrc 'Start-Lumina.ps1'),
          (Join-Path $kitSrc 'Backup-Lumina.ps1'), (Join-Path $kitSrc 'README.txt') -Destination $output

$commit = ''; $dirty = ''
$ErrorActionPreference = 'Continue'   # git is optional; Windows PowerShell 5.1 turns its stderr into errors
try {
    $commit = (& git -C $repo rev-parse --short HEAD 2>$null)
    if (& git -C $repo status --porcelain 2>$null) { $dirty = '+local changes' }
} catch { } finally { $ErrorActionPreference = 'Stop' }
Set-Content (Join-Path $output 'version.txt') "built $(Get-Date -Format 'yyyy-MM-dd HH:mm') from $commit $dirty".Trim() -Encoding ASCII

# ---------------------------------------------------------------- 4. tools (schema + setup)
Step '4/6 Database tools'
$tools = Join-Path $output 'tools'
New-Item -ItemType Directory -Force -Path (Join-Path $tools 'prisma') | Out-Null
Copy-Item (Join-Path $kitSrc 'tools\lumina-setup.mjs') $tools
Copy-Item (Join-Path $repo 'prisma\schema.prisma') (Join-Path $tools 'prisma\schema.prisma')
# Same Prisma / bcrypt versions as the app, read from package-lock.json with a regex
# (Windows PowerShell 5.1 ConvertFrom-Json fails on the lock file's empty "" key).
$lockText = Get-Content $lock -Raw -Encoding UTF8
$toolsPkg = Get-Content (Join-Path $kitSrc 'tools\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($name in @($toolsPkg.dependencies.PSObject.Properties.Name)) {
    $m = [regex]::Match($lockText, '"node_modules/' + [regex]::Escape($name) + '"\s*:\s*\{\s*"version"\s*:\s*"([^"]+)"')
    if (-not $m.Success) { throw "$name was not found in package-lock.json." }
    $toolsPkg.dependencies.$name = $m.Groups[1].Value
}
[IO.File]::WriteAllText((Join-Path $tools 'package.json'), ($toolsPkg | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding($false)))
Invoke-Native $npm @('install', '--no-audit', '--no-fund', '--omit=dev') $tools
Invoke-Native $npm @('exec', '--', 'prisma', 'generate', '--schema', 'prisma/schema.prisma') $tools
if (-not (Get-ChildItem (Join-Path $tools 'node_modules\@prisma\engines') -Filter 'schema-engine*windows*' -ErrorAction SilentlyContinue)) {
    Write-Warning 'The Prisma schema engine for Windows was not found in tools\node_modules\@prisma\engines. The installer may fail to create the database tables.'
}

# ---------------------------------------------------------------- 5. desktop app
# Lumina Stock as a Windows app (desktop\, Electron). The installer puts it on the main PC;
# counter PCs run desktop\Lumina-Stock-Desktop-Setup-*.exe on its own. -NoDesktop skips it.
if (-not $NoDesktop) {
    Step '5/6 Desktop app (Windows installer)'
    $desktopSrc = Join-Path $repo 'desktop'
    $desktopLock = Join-Path $desktopSrc 'package-lock.json'
    $desktopInstalled = Join-Path $desktopSrc 'node_modules\.package-lock.json'
    if ($CleanNpm -or -not (Test-Path $desktopInstalled) -or ((Get-Item $desktopLock).LastWriteTime -gt (Get-Item $desktopInstalled).LastWriteTime)) {
        Invoke-Native $npm @('ci', '--no-audit', '--no-fund') $desktopSrc
    }
    $desktopDist = Join-Path $desktopSrc 'dist'
    if (Test-Path $desktopDist) { Remove-Item $desktopDist -Recurse -Force }
    Invoke-Native $npm @('run', 'dist:win') $desktopSrc
    $setup = Get-ChildItem $desktopDist -Filter 'Lumina-Stock-Desktop-Setup-*.exe' | Select-Object -First 1
    if (-not $setup) { throw 'The desktop app build did not produce desktop\dist\Lumina-Stock-Desktop-Setup-*.exe.' }
    New-Item -ItemType Directory -Force -Path (Join-Path $output 'desktop') | Out-Null
    Copy-Item $setup.FullName (Join-Path $output 'desktop')
    Write-Host "   $($setup.Name) ($([math]::Round($setup.Length / 1MB, 1)) MB)"
} else {
    Step '5/6 Desktop app (skipped: -NoDesktop)'
}

# ---------------------------------------------------------------- 6. installers
Step '6/6 Offline installers'
$kitInstallers = Join-Path $output 'installers'
New-Item -ItemType Directory -Force -Path $kitInstallers | Out-Null
if ($installersFrom) {
    Get-ChildItem $installersFrom -File | Where-Object { $_.Name -like 'postgresql-*.exe' -or $_.Name -like 'node-v*-win-x64.zip' } |
        Copy-Item -Destination $kitInstallers -Force
}
if (-not (Get-ChildItem $kitInstallers -Filter 'node-v*-win-x64.zip' -ErrorAction SilentlyContinue)) {
    $nodeZip = "node-$nodeVersion-win-x64.zip"
    Write-Host "   Downloading $nodeZip (once; kept in deploy\installers for future kits)..."
    New-Item -ItemType Directory -Force -Path $own | Out-Null
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    try {
        Invoke-WebRequest "https://nodejs.org/dist/$nodeVersion/$nodeZip" -OutFile (Join-Path $own $nodeZip) -UseBasicParsing
        Copy-Item (Join-Path $own $nodeZip) $kitInstallers
    } catch {
        Remove-Item (Join-Path $own $nodeZip) -Force -ErrorAction SilentlyContinue
        Write-Warning "Could not download Node.js: $($_.Exception.Message)"
    }
}

$missing = @()
if (-not (Get-ChildItem $kitInstallers -Filter 'postgresql-*.exe' -ErrorAction SilentlyContinue)) {
    $missing += 'postgresql-17.x-x-windows-x64.exe  (PostgreSQL 17 Windows installer from enterprisedb.com/downloads)'
}
if (-not (Get-ChildItem $kitInstallers -Filter 'node-v*-win-x64.zip' -ErrorAction SilentlyContinue)) {
    $missing += "node-$nodeVersion-win-x64.zip     (Node.js Windows 64-bit .zip from nodejs.org)"
}

if (-not $NoZip) {
    Step 'Making the zip'
    $zip = "$output.zip"
    Compress-Archive -Path (Join-Path $output '*') -DestinationPath $zip -CompressionLevel Optimal
    Write-Host "   $zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB)"
}

$took = [math]::Round(((Get-Date) - $started).TotalMinutes, 1)
Write-Host "`nDone in $took min. New kit: $output" -ForegroundColor Green
if ($missing) {
    Write-Host 'Missing offline installers. Put them in deploy\installers once (every new kit takes them from there):' -ForegroundColor Yellow
    $missing | ForEach-Object { Write-Host "   - $_" -ForegroundColor Yellow }
    Write-Host '   ...and copy them into this kit''s installers\ folder too (or run Make-Kit again).' -ForegroundColor Yellow
}
Start-Process explorer.exe $output
