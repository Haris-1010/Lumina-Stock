<#
.SYNOPSIS
  One-step offline installation (and update) of Lumina Stock on a Windows PC.
  Started by Install.cmd. Needs no internet.

.DESCRIPTION
  First install:
    1. asks the store name and the owner's name / email,
    2. installs PostgreSQL 17 from installers\ (if this PC has no PostgreSQL),
    3. creates the database and its own database user,
    4. installs Node.js (from installers\), the website and the database tables,
    5. creates the store and the owner account,
    6. runs the website at Windows startup (scheduled task "Lumina Stock"), opens the firewall port,
       and installs the Lumina Stock desktop app (if the kit has desktop\),
    7. schedules a nightly backup (C:\LuminaStockData\Backups),
    8. shows the owner's password ONCE and opens the sign-in page.

  Update (Lumina Stock already installed): backs up the database first, replaces the
  program files, updates the database tables, keeps the data and settings.

  -ResetAdminPasswordOnly (Reset-AdminPassword.cmd): only gives the store owner a new
  temporary password. Changes nothing else.
#>
param([switch]$ResetAdminPasswordOnly)
$ErrorActionPreference = 'Stop'

$kit         = $PSScriptRoot
$installers  = Join-Path $kit 'installers'
$installRoot = 'C:\LuminaStock'
$dataRoot    = 'C:\LuminaStockData'
$envFile     = Join-Path $installRoot 'lumina.env'
$kitSecrets  = Join-Path $dataRoot 'postgres-superuser.json'
$taskName    = 'Lumina Stock'
$backupTask  = 'Lumina Stock Nightly Backup'
$dbName      = 'lumina_stock'
$dbUser      = 'lumina'
# License file folder (license.json). The website reads it; updates never touch it.
$licenseDir  = Join-Path $env:ProgramData 'LuminaStock'

function Step([string]$t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Done([string]$t) { Write-Host "   $t" -ForegroundColor Green }
function Stop-Install([string]$t) { Write-Host "`n$t" -ForegroundColor Red; exit 1 }
function New-Password([int]$length = 24) {
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'.ToCharArray()
    $bytes = New-Object byte[] $length
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}
function Ask([string]$question, [string]$default = '', [switch]$Required) {
    while ($true) {
        $suffix = if ($default) { " [$default]" } else { '' }
        $a = (Read-Host "   $question$suffix").Trim()
        if (-not $a) { $a = $default }
        if ($a -or -not $Required) { return $a }
        Write-Host '   This is required.' -ForegroundColor Yellow
    }
}
function Protect-AdminOnly([string]$path) {
    & icacls $path /inheritance:r /grant 'Administrators:F' /grant 'SYSTEM:F' /Q | Out-Null
}
function Write-Utf8([string]$path, [string]$text) {
    [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
}
function Read-Settings {
    $s = [ordered]@{}
    if (Test-Path $envFile) {
        foreach ($line in Get-Content $envFile) {
            $i = $line.IndexOf('=')
            if ($i -gt 0 -and -not $line.TrimStart().StartsWith('#')) { $s[$line.Substring(0, $i).Trim()] = $line.Substring($i + 1).Trim() }
        }
    }
    $s
}
function Save-Settings($s) {
    $lines = @('# Lumina Stock settings (written by the offline installer). Only administrators can read this file.')
    foreach ($k in $s.Keys) { $lines += "$k=$($s[$k])" }
    Write-Utf8 $envFile (($lines -join "`r`n") + "`r`n")
    Protect-AdminOnly $envFile
}
function Get-PgBin([string]$exe) {
    Get-ChildItem (Join-Path $env:ProgramFiles "PostgreSQL\*\bin\$exe") -ErrorAction SilentlyContinue |
        Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1
}
# Runs one SQL statement and returns its text; $null when the login (or the statement) fails.
function Invoke-Sql([string]$user, [string]$password, [string]$database, [string]$sql, [string]$port = '5432') {
    $psql = Get-PgBin 'psql.exe'
    if (-not $psql) { return $null }
    # The SQL goes in a file: Windows PowerShell 5.1 strips double quotes from native arguments.
    $sqlFile = [IO.Path]::GetTempFileName()
    Write-Utf8 $sqlFile $sql
    $env:PGPASSWORD = $password
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = & $psql.FullName -h localhost -p $port -U $user -d $database -w -X -q -tA -v ON_ERROR_STOP=1 -f $sqlFile 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }
        return "$out".Trim()
    } finally {
        $ErrorActionPreference = $saved
        Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
        Remove-Item $sqlFile -Force -ErrorAction SilentlyContinue
    }
}
function Read-Secret([string]$question) {
    $secure = Read-Host "   $question" -AsSecureString
    [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}
# The "postgres" superuser password: saved by an earlier kit install, else asked (checked, 3 tries).
function Get-SuperPassword([string]$known, [string]$port) {
    if ($known -and (Invoke-Sql 'postgres' $known 'postgres' 'SELECT 1' $port) -eq '1') { return $known }
    for ($i = 1; $i -le 3; $i++) {
        $pw = Read-Secret 'Enter the password of the PostgreSQL "postgres" user (set when PostgreSQL was installed)'
        if ((Invoke-Sql 'postgres' $pw 'postgres' 'SELECT 1' $port) -eq '1') {
            Write-Utf8 $kitSecrets (@{ password = $pw; port = $port } | ConvertTo-Json)
            Protect-AdminOnly $kitSecrets
            return $pw
        }
        Write-Host "   Wrong password, or PostgreSQL is not running on port $port." -ForegroundColor Yellow
    }
    return $null
}
# Creates (or repairs) the website's own database user and database.
function Set-AppDatabase([string]$superPassword, $s) {
    $port = $s['DB_PORT']
    $pw = $s['DB_PASSWORD'].Replace("'", "''")
    $roleExists = Invoke-Sql 'postgres' $superPassword 'postgres' "SELECT 1 FROM pg_roles WHERE rolname = '$($s['DB_USER'])'" $port
    $verb = if ($roleExists -eq '1') { 'ALTER' } else { 'CREATE' }
    if ($null -eq (Invoke-Sql 'postgres' $superPassword 'postgres' "$verb ROLE `"$($s['DB_USER'])`" WITH LOGIN PASSWORD '$pw'" $port)) {
        throw "Could not create the database user '$($s['DB_USER'])'."
    }
    $dbExists = Invoke-Sql 'postgres' $superPassword 'postgres' "SELECT 1 FROM pg_database WHERE datname = '$($s['DB_NAME'])'" $port
    if ($dbExists -ne '1') {
        if ($null -eq (Invoke-Sql 'postgres' $superPassword 'postgres' "CREATE DATABASE `"$($s['DB_NAME'])`" OWNER `"$($s['DB_USER'])`" ENCODING 'UTF8' TEMPLATE template0" $port)) {
            throw "Could not create the database '$($s['DB_NAME'])'."
        }
    }
    # PostgreSQL 15+ no longer lets every user create tables in "public".
    $null = Invoke-Sql 'postgres' $superPassword $s['DB_NAME'] "ALTER SCHEMA public OWNER TO `"$($s['DB_USER'])`"" $port
    # Tables made by someone else (e.g. "postgres" on a development PC) cannot be changed by the
    # website's user: "permission denied for table ...". Give everything in the database to it.
    $null = Invoke-Sql 'postgres' $superPassword 'postgres' "ALTER DATABASE `"$($s['DB_NAME'])`" OWNER TO `"$($s['DB_USER'])`"" $port
    if ($null -eq (Invoke-Sql 'postgres' $superPassword $s['DB_NAME'] ($ownAllSql.Replace('__APP_USER__', $s['DB_USER'])) $port)) {
        throw "Could not give the tables of database '$($s['DB_NAME'])' to the user '$($s['DB_USER'])'."
    }
}
# Makes the website's user the owner of every table, view, sequence, type and function in "public".
# A sequence that belongs to a table column follows its table (ALTER SEQUENCE refuses it).
$ownAllSql = @'
DO $own$
DECLARE
  app text := '__APP_USER__';
  r record;
BEGIN
  FOR r IN
    SELECT c.relname, c.relkind
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND pg_get_userbyid(c.relowner) <> app
    ORDER BY c.relkind = 'S'
  LOOP
    BEGIN
      EXECUTE format('ALTER %s public.%I OWNER TO %I',
        CASE r.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'f' THEN 'FOREIGN TABLE'
                       WHEN 'S' THEN 'SEQUENCE' ELSE 'TABLE' END,
        r.relname, app);
    EXCEPTION WHEN feature_not_supported OR object_not_in_prerequisite_state THEN NULL;
    END;
  END LOOP;
  FOR r IN
    SELECT t.typname, t.typtype
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND pg_get_userbyid(t.typowner) <> app
      AND (t.typtype IN ('e', 'd')
           OR (t.typtype = 'c' AND EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c')))
  LOOP
    EXECUTE format('ALTER %s public.%I OWNER TO %I', CASE r.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END, r.typname, app);
  END LOOP;
  FOR r IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args, p.prokind
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND pg_get_userbyid(p.proowner) <> app
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER %s public.%I(%s) OWNER TO %I',
      CASE r.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'a' THEN 'AGGREGATE' ELSE 'FUNCTION' END, r.proname, r.args, app);
  END LOOP;
END
$own$;
'@
# Tables in a database (as "postgres"); $null when it cannot be read.
function Get-TableCount([string]$superPassword, [string]$database, [string]$port) {
    Invoke-Sql 'postgres' $superPassword $database "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'" $port
}
# First install: which database to use. A database of the same name that this installer did not make
# (it belongs to another user and has tables) may be someone's development or test data, so ask.
function Select-AppDatabase([string]$superPassword, [string]$port) {
    $name = $dbName
    for ($n = 2; $n -le 20; $n++) {
        $owner = Invoke-Sql 'postgres' $superPassword 'postgres' "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = '$name'" $port
        if (-not $owner -or $owner -eq $dbUser) { return $name }   # new, or made by an earlier Lumina install
        $tables = Get-TableCount $superPassword $name $port
        if ($tables -eq '0') { return $name }
        Write-Host "   PostgreSQL on this PC already has a database '$name' with $tables tables (owner: $owner)." -ForegroundColor Yellow
        Write-Host '   It was not made by this installer - it may be development or test data.'
        Write-Host "     1 = use a NEW empty database for Lumina Stock (the existing one is not touched)"
        Write-Host "     2 = use '$name' with its data (its tables are given to the Lumina Stock website)"
        Write-Host '     3 = stop the installation'
        $choice = Ask 'Choice' '1'
        if ($choice -eq '2') { return $name }
        if ($choice -ne '1') { Stop-Install 'Installation stopped. Nothing was changed in PostgreSQL.' }
        $name = "${dbName}_$n"
    }
    Stop-Install 'Could not find a free database name.'
}
function Test-AppLogin($s) {
    (Invoke-Sql $s['DB_USER'] $s['DB_PASSWORD'] $s['DB_NAME'] 'SELECT 1' $s['DB_PORT']) -eq '1'
}
# Runs node in a tools folder with the settings as environment variables; returns the output lines.
function Invoke-Tool([string[]]$nodeArgs, [string]$toolsDir = (Join-Path $installRoot 'tools')) {
    $s = Read-Settings
    $saved = @{}
    foreach ($k in @('DATABASE_URL', 'DIRECT_URL', 'CHECKPOINT_DISABLE', 'PRISMA_HIDE_UPDATE_MESSAGE')) { $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process') }
    $env:DATABASE_URL = $s['DATABASE_URL']; $env:DIRECT_URL = $s['DATABASE_URL']
    $env:CHECKPOINT_DISABLE = '1'; $env:PRISMA_HIDE_UPDATE_MESSAGE = '1'
    $savedPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'   # log lines on stderr are not failures; exit code / JSON decide
    Push-Location $toolsDir
    try {
        $out = & (Join-Path $installRoot 'node\node.exe') @nodeArgs 2>&1 | ForEach-Object { "$_" }
        $script:toolExit = $LASTEXITCODE
        return $out
    } finally {
        Pop-Location
        $ErrorActionPreference = $savedPref
        foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k], 'Process') }
    }
}
function Invoke-Setup([string[]]$setupArgs) {
    $out = Invoke-Tool (@('lumina-setup.mjs') + $setupArgs)
    $line = $out | Where-Object { $_ -match '^\{"result"' } | Select-Object -Last 1
    if (-not $line) { $out | Select-Object -Last 20 | Out-Host; return $null }
    $r = $line | ConvertFrom-Json
    if ($r.result -eq 'error') { $out | Where-Object { $_ -notmatch '^\{"result"' } | Select-Object -Last 10 | Out-Host }
    $r
}
# Brings the database tables up to the kit's schema (prisma db push). It refuses changes that would
# delete data; then nothing is changed.
function Update-Schema([string]$toolsDir) {
    for ($try = 1; $try -le 2; $try++) {
        $out = Invoke-Tool @('node_modules\prisma\build\index.js', 'db', 'push', '--skip-generate', '--schema', 'prisma\schema.prisma') $toolsDir
        if ($script:toolExit -eq 0) { return $true }
        if ($try -eq 1) { Start-Sleep -Seconds 3 }
    }
    $out | Select-Object -Last 25 | Out-Host
    return $false
}
function Stop-Lumina {
    # Windows PowerShell 5.1 turns redirected native stderr into errors; the task may not exist yet.
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & schtasks.exe /End /TN $taskName 2>$null | Out-Null } finally { $ErrorActionPreference = $saved }
    $nodeExe = Join-Path $installRoot 'node\node.exe'
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ExecutablePath -eq $nodeExe -or ($_.CommandLine -and $_.CommandLine -like "*$installRoot\Start-Lumina.ps1*") } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2
}
function Wait-Website([string]$url, [int]$seconds = 90) {
    $until = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $until) {
        try {
            $r = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0 -ErrorAction Stop
            if ($r.StatusCode -lt 500) { return $true }
        } catch {
            $code = $_.Exception.Response.StatusCode.value__
            if ($code -and $code -lt 500) { return $true }
        }
        Start-Sleep -Seconds 2
    }
    return $false
}
function Ask-StoreDetails {
    $script:store      = Ask 'Store / business name' -Required
    $script:phone      = Ask 'Phone'
    $script:city       = Ask 'City'
    $script:ownerName  = Ask "Owner's name" 'Store Owner'
    $script:ownerEmail = Ask 'Owner login email' 'owner@lumina.local'
}
function Show-Credentials($c, [string]$url) {
    $firstLoginFile = Join-Path $dataRoot 'FirstLogin.txt'
    $text = @(
        'Lumina Stock - sign-in',
        "Created            : $(Get-Date -Format 'yyyy-MM-dd HH:mm')",
        "Store              : $($c.store)",
        "Address            : $url",
        "Login email        : $($c.email)",
        "Temporary password : $($c.password)",
        '',
        '1. License: the License page opens first. Send its Installation ID to your',
        '   Lumina Stock provider and install the license file you receive.',
        '2. Sign in with the email and temporary password above.',
        '3. Choose your own password: round button top-right > Change Password.',
        '4. Delete this file afterwards.',
        '   Forgotten password: run Reset-AdminPassword.cmd from the kit.'
    ) -join "`r`n"
    Write-Utf8 $firstLoginFile $text
    Protect-AdminOnly $firstLoginFile
    Write-Host ''
    Write-Host ' WRITE THIS DOWN:' -ForegroundColor Yellow
    Write-Host "   Login email        : $($c.email)" -ForegroundColor Yellow
    Write-Host "   Password           : $($c.password)" -ForegroundColor Yellow
    Write-Host "   (also saved in $firstLoginFile - delete it after the first sign-in)"
    Start-Process notepad.exe $firstLoginFile
}
# Same as the website (src/lib/license/offline-license.ts) and HART POS / MediCoreX:
# SHA-256 of "Lumina Stock|<Windows MachineGuid in lower case>", as 64 hex characters.
function Get-InstallationId {
    $key = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
    $guid = $key.OpenSubKey('SOFTWARE\Microsoft\Cryptography').GetValue('MachineGuid')
    if (-not $guid) { throw 'Windows MachineGuid not found.' }
    $bytes = [Text.Encoding]::UTF8.GetBytes('Lumina Stock|' + "$guid".Trim().ToLowerInvariant())
    $hash = [Security.Cryptography.SHA256]::Create().ComputeHash($bytes)
    -join ($hash | ForEach-Object { $_.ToString('x2') })
}
function Get-LanAddresses {
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
        Select-Object -ExpandProperty IPAddress
}

# ---------------------------------------------------------------- checks
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Stop-Install 'Run Install.cmd (it asks for administrator rights).' }
if (-not [Environment]::Is64BitOperatingSystem) { Stop-Install 'Lumina Stock needs 64-bit Windows.' }
if (-not (Test-Path (Join-Path $kit 'app\server.js'))) { Stop-Install "The kit is incomplete: $kit\app\server.js is missing." }

$version = if (Test-Path (Join-Path $kit 'version.txt')) { (Get-Content (Join-Path $kit 'version.txt') -Raw).Trim() } else { '' }
Write-Host "Lumina Stock offline installer $version" -ForegroundColor White
# Installed = settings AND the website are there. A first install that stopped half-way (settings written,
# website not yet copied) is simply run again as a first install.
$isUpdate = (Test-Path $envFile) -and (Test-Path (Join-Path $installRoot 'app\server.js'))
New-Item -ItemType Directory -Force -Path $installRoot, $dataRoot | Out-Null

if ($ResetAdminPasswordOnly) {
    if (-not $isUpdate) { Stop-Install 'Lumina Stock is not installed on this PC yet - run Install.cmd first.' }
    Step 'New temporary password for the store owner'
    $r = Invoke-Setup @('reset')
    if (-not $r -or $r.result -ne 'reset') { Stop-Install "Could not create a new password: $($r.message) Nothing was changed." }
    $url = "http://localhost:$((Read-Settings)['PORT'])"
    Show-Credentials $r $url
    Start-Process "$url/sign-in"
    exit 0
}

# ---------------------------------------------------------------- 1. questions
$settings = Read-Settings
if (-not $isUpdate) {
    Step '1/8 Store details'
    Ask-StoreDetails
    $port = Ask 'Website port' '3000'
    if ($port -notmatch '^\d+$') { Stop-Install "Port '$port' is not a number." }
    if (Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue) {
        Stop-Install "Port $port is already used by another program. Run Install.cmd again and choose another port (e.g. 3001)."
    }
} else {
    Step '1/8 Lumina Stock is already installed - updating it (data and settings are kept)'
    $port = $settings['PORT']
}

# ---------------------------------------------------------------- 2. PostgreSQL
Step '2/8 PostgreSQL'
$pgService = Get-Service 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
$superPassword = $null
$pgPort = '5432'
if (Test-Path $kitSecrets) {
    $saved = Get-Content $kitSecrets -Raw | ConvertFrom-Json
    $superPassword = $saved.password
    if ($saved.port) { $pgPort = "$($saved.port)" }
}
if ($isUpdate -and $settings['DB_PORT']) { $pgPort = $settings['DB_PORT'] }

if (-not $pgService) {
    $pgSetup = Get-ChildItem $installers -Filter 'postgresql-*.exe' -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $pgSetup) { Stop-Install 'PostgreSQL is not installed and installers\postgresql-17-...-windows-x64.exe is missing from the kit.' }
    $superPassword = New-Password
    Write-Host "   Installing $($pgSetup.Name) (a few minutes, the window may look idle)..."
    $pgArgs = @('--mode', 'unattended', '--unattendedmodeui', 'none', '--superpassword', $superPassword,
                '--serverport', $pgPort, '--disable-components', 'pgAdmin,stackbuilder')
    $p = Start-Process $pgSetup.FullName -ArgumentList $pgArgs -Wait -PassThru
    if ($p.ExitCode -ne 0) { Stop-Install "PostgreSQL setup failed (exit code $($p.ExitCode)). Its log is in $env:TEMP (install-postgresql.log)." }
    Write-Utf8 $kitSecrets (@{ password = $superPassword; port = $pgPort } | ConvertTo-Json)
    Protect-AdminOnly $kitSecrets
    $pgService = Get-Service 'postgresql*' | Select-Object -First 1
    Done 'PostgreSQL installed.'
} else {
    Done "Found PostgreSQL ($($pgService.Name))."
}
if ($pgService.Status -ne 'Running') { Start-Service $pgService.Name; Start-Sleep -Seconds 3 }
Set-Service $pgService.Name -StartupType Automatic

# ---------------------------------------------------------------- 3. database
Step '3/8 Database'
if (-not $isUpdate) {
    $superPassword = Get-SuperPassword $superPassword $pgPort
    if (-not $superPassword) { Stop-Install 'Could not sign in to PostgreSQL as "postgres". Nothing was installed.' }
    $appDb = Select-AppDatabase $superPassword $pgPort
    $dbPassword = New-Password
    $settings = [ordered]@{
        PORT          = $port
        DB_HOST       = 'localhost'
        DB_PORT       = $pgPort
        DB_NAME       = $appDb
        DB_USER       = $dbUser
        DB_PASSWORD   = $dbPassword
        DATABASE_URL  = "postgresql://${dbUser}:$dbPassword@localhost:$pgPort/${appDb}?schema=public"
        DIRECT_URL    = "postgresql://${dbUser}:$dbPassword@localhost:$pgPort/${appDb}?schema=public"
        AUTH_SECRET   = New-Password 48
        COOKIE_SECURE = 'false'
    }
    try { Set-AppDatabase $superPassword $settings } catch { Stop-Install $_.Exception.Message }
    Save-Settings $settings
    if (-not (Test-AppLogin $settings)) { Stop-Install 'The new database user cannot sign in to PostgreSQL (check pg_hba.conf).' }
    Done "Database '$appDb' ready."
} elseif (-not (Test-AppLogin $settings)) {
    # Breaks when PostgreSQL was re-installed or upgraded. Repair it before the backup.
    Write-Host "   The website cannot sign in to database '$($settings['DB_NAME'])' - repairing it." -ForegroundColor Yellow
    $superPassword = Get-SuperPassword $superPassword $settings['DB_PORT']
    if (-not $superPassword) { Stop-Install 'Could not sign in to PostgreSQL as "postgres". Nothing was changed.' }
    try { Set-AppDatabase $superPassword $settings } catch { Stop-Install $_.Exception.Message }
    if (-not (Test-AppLogin $settings)) { Stop-Install 'Database login still fails - check PostgreSQL (pg_hba.conf, port).' }
    Done 'Database login repaired.'
} else {
    Done 'Database login works.'
}
# Offline license check on (also for PCs installed before the kit had it).
if ($settings['LICENSE_MODE'] -ne 'offline' -or $settings['LICENSE_DIR'] -ne $licenseDir) {
    $settings['LICENSE_MODE'] = 'offline'
    $settings['LICENSE_DIR']  = $licenseDir
    Save-Settings $settings
}
New-Item -ItemType Directory -Force -Path $licenseDir | Out-Null

# ---------------------------------------------------------------- 4. backup before update
if ($isUpdate) {
    Step '4/8 Backup before update'
    try {
        & (Join-Path $kit 'Backup-Lumina.ps1') -InstallRoot $installRoot -BackupRoot (Join-Path $dataRoot 'Backups') -Reason 'PreUpdate'
        Done 'Database backed up.'
    } catch {
        Write-Warning "Backup failed: $($_.Exception.Message)"
        $go = Read-Host '   Continue the update without a backup? (y/N)'
        if ($go -notmatch '^[yY]') { Stop-Install 'Update cancelled. Nothing was changed.' }
    }
} else {
    Step '4/8 Backup before update (skipped: new installation)'
}

# ---------------------------------------------------------------- 5. program files
Step '5/8 Program files (Node.js, website, database tools)'
Stop-Lumina
$nodeZip = Get-ChildItem $installers -Filter 'node-v*-win-x64.zip' -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
$nodeDir = Join-Path $installRoot 'node'
if ($nodeZip) {
    $tmp = Join-Path $env:TEMP ('lumina-node-' + [Guid]::NewGuid().ToString('N'))
    Expand-Archive $nodeZip.FullName -DestinationPath $tmp -Force
    $inner = Get-ChildItem $tmp -Directory | Select-Object -First 1
    if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }
    Move-Item $inner.FullName $nodeDir
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Done "Node.js $($nodeZip.Name -replace '^node-(v[\d.]+)-.*$', '$1')."
} elseif (-not (Test-Path (Join-Path $nodeDir 'node.exe'))) {
    Stop-Install 'installers\node-v...-win-x64.zip is missing from the kit.'
}
# Database tables first, straight from the kit: if that fails, the installed version is untouched.
Write-Host '   Updating the database tables...'
if (-not (Update-Schema (Join-Path $kit 'tools'))) {
    if ($isUpdate) {
        Start-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        Write-Host '   The previous version was started again; nothing was changed. The backup from step 4 is in' -ForegroundColor Red
        Write-Host "   $dataRoot\Backups. Send the messages above to your Lumina Stock provider." -ForegroundColor Red
    }
    Stop-Install 'Database tables could not be created / updated.'
}
Done 'Database tables are up to date.'
foreach ($dir in 'app', 'tools') {
    & robocopy (Join-Path $kit $dir) (Join-Path $installRoot $dir) /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
    if ($LASTEXITCODE -ge 8) { Stop-Install "Copying $dir failed (robocopy exit $LASTEXITCODE). Is a file still in use? Restart the PC and run Install.cmd again." }
}
Copy-Item (Join-Path $kit 'Start-Lumina.ps1'), (Join-Path $kit 'Backup-Lumina.ps1') $installRoot -Force
if ($version) { Set-Content (Join-Path $installRoot 'version.txt') $version -Encoding ASCII }
Done "Installed in $installRoot."

# ---------------------------------------------------------------- 6. store + owner
$credentials = $null
$status = Invoke-Setup @('status')
if (-not $status -or $status.result -ne 'status') { Stop-Install "Could not read the database: $($status.message)" }
if ([int]$status.stores -eq 0) {
    Step '6/8 Creating the store and the owner account'
    if ($isUpdate) { Write-Host '   The database has no store yet.'; Ask-StoreDetails }
    # key value pairs; empty answers are left out (Windows PowerShell drops empty native arguments).
    $a = @('create', '--store', $store, '--owner', $ownerName, '--email', $ownerEmail)
    if ($phone) { $a += @('--phone', $phone) }
    if ($city)  { $a += @('--city', $city) }
    $r = Invoke-Setup $a
    if (-not $r -or $r.result -ne 'created') { Stop-Install "Creating the store failed: $($r.message)" }
    $credentials = $r
    Done "Store '$($r.store)' created."
} else {
    Step '6/8 Store (kept)'
    Done "The database already has $($status.stores) store(s) and $($status.users) user(s)."
    if (-not $isUpdate) {
        $a = Read-Host '   Create a NEW temporary password for the store owner? (y/N)'
        if ($a -match '^[yY]') {
            $r = Invoke-Setup @('reset')
            if ($r -and $r.result -eq 'reset') { $credentials = $r } else { Write-Warning "Could not create a new password: $($r.message)" }
        }
    }
}

# ---------------------------------------------------------------- 7. run at startup + firewall
Step '7/8 Website service (starts with Windows)'
$action    = New-ScheduledTaskAction -Execute 'powershell.exe' `
             -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$installRoot\Start-Lumina.ps1`" -InstallRoot `"$installRoot`"" `
             -WorkingDirectory $installRoot
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principalT = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
# No time limit (the default stops tasks after 3 days); restart the wrapper if it ever dies.
$taskSettings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
                -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principalT -Settings $taskSettings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

$ruleName = "Lumina Stock (TCP $port)"
Get-NetFirewallRule -DisplayName 'Lumina Stock (TCP *' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort ([int]$port) -Action Allow -Profile Domain, Private | Out-Null

$url = "http://localhost:$port"
Write-Host "   Waiting for the website on $url ..."
if (Wait-Website "$url/license") {
    Done 'The website is running.'
} else {
    Write-Warning "The website did not answer yet. See $installRoot\logs\server-error.log"
}

# ---------------------------------------------------------------- 7b. desktop app
# The Lumina Stock window app (desktop\Lumina-Stock-Desktop-Setup-*.exe, made by Make-Kit).
# desktop.json tells it that this PC is the main computer and which port the server uses;
# counter PCs have no such file and find this PC on the network instead.
Write-Utf8 (Join-Path $installRoot 'desktop.json') ((@{ port = [int]$port } | ConvertTo-Json) + "`r`n")
$desktopExe = Join-Path $env:ProgramFiles 'Lumina Stock\LuminaStock.exe'
$desktopSetup = Get-ChildItem (Join-Path $kit 'desktop') -Filter 'Lumina-Stock-Desktop-Setup-*.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($desktopSetup) {
    Write-Host '   Installing the Lumina Stock desktop app...'
    Get-Process LuminaStock -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    $p = Start-Process -FilePath $desktopSetup.FullName -ArgumentList '/S', '/allusers' -Wait -PassThru
    if ($p.ExitCode -eq 0 -and (Test-Path $desktopExe)) { Done 'Desktop app installed (Desktop and Start menu: "Lumina Stock").' }
    else { Write-Warning "The desktop app could not be installed (exit code $($p.ExitCode)). The website still works in the browser." }
}

# ---------------------------------------------------------------- 8. nightly backup
Step '8/8 Nightly backup'
$backupAction = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$installRoot\Backup-Lumina.ps1`""
& schtasks.exe /Create /TN $backupTask /TR $backupAction /SC DAILY /ST 02:00 /RU SYSTEM /RL HIGHEST /F | Out-Null
Done "Every night at 02:00 into $dataRoot\Backups (kept 30 days)."

# ---------------------------------------------------------------- finish
Write-Host ''
Write-Host '==============================================================' -ForegroundColor Green
Write-Host ' Lumina Stock is installed.' -ForegroundColor Green
Write-Host "   On this PC        : $url"
foreach ($ip in Get-LanAddresses) { Write-Host "   Other PCs / phones: http://${ip}:$port" }
if ($credentials) { Show-Credentials $credentials $url }
elseif ($isUpdate) { Write-Host ' Sign in as before. Forgot the password? Run Reset-AdminPassword.cmd.' }
Write-Host ''
if (Test-Path (Join-Path $licenseDir 'license.json')) {
    Write-Host ' License: installed (the License page shows until when it is valid).'
} else {
    try {
        $installationId = Get-InstallationId
        $idFile = Join-Path $dataRoot 'InstallationID.txt'
        Write-Utf8 $idFile ("Lumina Stock - Installation ID of this PC`r`n`r`n$installationId`r`n`r`nSend it to your Lumina Stock provider, then install the license file on $url/license`r`n")
        Write-Host ' LICENSE NEEDED. Send this Installation ID to your Lumina Stock provider:' -ForegroundColor Yellow
        Write-Host "   $installationId" -ForegroundColor Yellow
        Write-Host "   (also in $idFile). Then install the license file on the License page."
    } catch {
        Write-Host ' LICENSE NEEDED: the License page shows the Installation ID to send to your provider.' -ForegroundColor Yellow
    }
}
Write-Host '==============================================================' -ForegroundColor Green
if (Test-Path $desktopExe) {
    # Through Explorer, so the app runs as the signed-in user and not with this window's administrator rights.
    Start-Process explorer.exe "`"$desktopExe`""
} else {
    Start-Process "$url/license"
}
