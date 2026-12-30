# Shared by the other scripts here. Made for Windows PowerShell 5.1.

$ErrorActionPreference = 'Stop'
$Project = Split-Path -Parent $PSScriptRoot
$Logs = Join-Path $Project 'storage\logs'
$CodesLog = Join-Path $Logs 'mail.log'
# Which programs start.ps1 has opened, so that stop.ps1 closes those and nothing else.
$RunningFile = Join-Path $Project 'storage\framework\fanvoy-running.json'

# One value from .env. Only ask for values that may be shown.
function Get-EnvValue([string]$Name) {
    $file = Join-Path $Project '.env'
    if (-not (Test-Path -LiteralPath $file)) { return '' }
    $line = Get-Content -LiteralPath $file | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
    if (-not $line) { return '' }
    return ($line -replace '^[^=]*=', '').Trim().Trim('"', "'")
}

function Get-RequiredValue([string]$Name) {
    $value = Get-EnvValue $Name
    if ($value) { return $value }
    Write-Host "$Name is missing in the file .env of this folder. The file .env.example shows how it looks." -ForegroundColor Red
    exit 1
}

# Where things are on this computer. This is Fanvoy's own PostgreSQL folder. The Windows service "postgresql-x64-17"
# belongs to other projects: these scripts never touch it.
$PostgresPrograms = Get-RequiredValue 'POSTGRES_PROGRAMS'
$FanvoyDatabaseFolder = Get-RequiredValue 'POSTGRES_DATA'
$FanvoyDatabasePort = [int](Get-RequiredValue 'DB_PORT')
$PhpWhenNotInPath = Get-EnvValue 'PHP_PROGRAM'

function Find-Php {
    $found = Get-Command php.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $php = $found.Source } else { $php = $PhpWhenNotInPath }
    if (-not $php -or -not (Test-Path -LiteralPath $php)) { throw 'PHP was not found. Install PHP 8.3, or write where it is after PHP_PROGRAM= in .env.' }
    & $php -d display_startup_errors=0 -d log_errors=0 -r "exit(PHP_VERSION_ID >= 80300 && extension_loaded('pdo_pgsql') ? 0 : 1);"
    if ($LASTEXITCODE -ne 0) { throw "$php must be PHP 8.3 or newer with the extension pdo_pgsql turned on." }
    return $php
}

# The programs from the last start that are still the same ones. Windows gives old numbers (PIDs) to new programs,
# so the start time and the file must match too.
function Get-RunningParts {
    if (-not (Test-Path -LiteralPath $RunningFile)) { return }
    foreach ($part in @((Get-Content -LiteralPath $RunningFile -Raw | ConvertFrom-Json).parts)) {
        $process = Get-Process -Id $part.id -ErrorAction SilentlyContinue
        if ($process -and $process.Path -eq $part.path -and $process.StartTime.Ticks -eq [long]$part.started) {
            [pscustomobject]@{ Name = $part.name; Process = $process }
        }
    }
}

function Stop-RunningParts {
    foreach ($part in @(Get-RunningParts)) {
        Stop-Process -InputObject $part.Process -Force -ErrorAction SilentlyContinue
        if ($part.Process.WaitForExit(10000)) { Write-Host "Stopped: $($part.Name)" }
        else { throw "Could not stop: $($part.Name) (process $($part.Process.Id))." }
    }
    if (Test-Path -LiteralPath $RunningFile) { Remove-Item -LiteralPath $RunningFile -Confirm:$false }
}

# Runs pg_ctl for one data folder in a hidden window of its own: PostgreSQL would close together with this window otherwise.
function Invoke-PgCtl([string]$Arguments, [string]$Folder) {
    $program = Join-Path $PostgresPrograms 'pg_ctl.exe'
    if (-not (Test-Path -LiteralPath $program)) { throw "PostgreSQL was not found at $program. Change POSTGRES_PROGRAMS in .env." }
    $process = Start-Process -FilePath $program -ArgumentList "$Arguments -D `"$Folder`"" -WindowStyle Hidden -PassThru
    $null = $process.Handle # Without this, PowerShell 5.1 forgets the exit code.
    if (-not $process.WaitForExit(90000)) { throw 'PostgreSQL did not answer within 90 seconds.' }
    return $process.ExitCode
}

function Test-DatabaseRunning([string]$Folder) { return (Invoke-PgCtl 'status' $Folder) -eq 0 }

function Stop-Database([string]$Folder) {
    if (-not (Test-DatabaseRunning $Folder)) { return }
    if ((Invoke-PgCtl 'stop -m fast' $Folder) -ne 0) { throw 'PostgreSQL could not be stopped.' }
    Write-Host 'Stopped: database'
}
