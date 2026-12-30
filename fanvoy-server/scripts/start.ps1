# Starts the Fanvoy server on this computer, for testing with your own phone. Not for real use on the internet.
# Double-click start.cmd, or: powershell -ExecutionPolicy Bypass -File scripts\start.ps1 [-Port 8000] [-LivePort 8090]
param(
    # What is left out comes from .env: WEB_PORT, REVERB_PORT, POSTGRES_DATA and DB_PORT.
    [int]$Port = 0,
    [int]$LivePort = 0,
    # Only when the address found by itself is the wrong one.
    [string]$Address = '',
    [string]$DatabaseFolder = '',
    [int]$DatabasePort = 0
)
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $Port) { $Port = [int](Get-RequiredValue 'WEB_PORT') }
if (-not $LivePort) { $LivePort = [int](Get-RequiredValue 'REVERB_PORT') }
if (-not $DatabaseFolder) { $DatabaseFolder = $FanvoyDatabaseFolder }
if (-not $DatabasePort) { $DatabasePort = $FanvoyDatabasePort }

function Get-PortOwner([int]$Number) {
    $listener = Get-NetTCPConnection -LocalPort $Number -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) { return "$((Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue).ProcessName) (process $($listener.OwningProcess))" }
}

function Assert-PortFree([int]$Number, [string]$Option) {
    $owner = Get-PortOwner $Number
    if ($owner) { throw "Port $Number is already used by $owner. Nothing was closed. Close that program yourself, or add $Option with another number." }
}

# The address other devices at home can reach. Wi-Fi first, then cable. Networks without a router (VirtualBox) do not count.
function Find-Address {
    $real = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' })
    $networks = @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.IPv4Address -and ($real.ifIndex -contains $_.InterfaceIndex) })
    $wifi = @($real | Where-Object { $_.PhysicalMediaType -match '802\.11' } | ForEach-Object { $_.ifIndex })
    $best = $networks | Sort-Object { if ($wifi -contains $_.InterfaceIndex) { 0 } else { 1 } } | Select-Object -First 1
    if ($best) { return @($best.IPv4Address)[0].IPAddress }
}

function Start-Database {
    if (Test-DatabaseRunning $DatabaseFolder) { Write-Host 'Database: already running'; return $false }
    $owner = Get-PortOwner $DatabasePort
    if ($owner) { throw "Port $DatabasePort is needed for Fanvoy's database but is used by $owner. Nothing was closed." }
    $log = Join-Path (Split-Path -Parent $DatabaseFolder) 'pg.log'
    if ((Invoke-PgCtl "start -w -l `"$log`"" $DatabaseFolder) -ne 0) { throw "The database did not start. The reason is at the end of $log" }
    Write-Host 'Database: started'
    return $true
}

$parts = @()
function Start-Part([string]$Name, [string]$Arguments, [string]$Folder = $Project) {
    $process = Start-Process -FilePath $php -ArgumentList $Arguments -WorkingDirectory $Folder -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $Logs "$Name.log") -RedirectStandardError (Join-Path $Logs "$Name-errors.log")
    $script:parts += @{ name = $Name; id = $process.Id; path = $php; started = "$($process.StartTime.Ticks)" }
    @{ parts = $script:parts } | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $RunningFile -Encoding UTF8
}

function Wait-UntilReady {
    $end = (Get-Date).AddSeconds(40)
    while ((Get-Date) -lt $end) {
        if (@(Get-RunningParts).Count -lt $parts.Count) { break }
        try {
            $answer = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/up" -UseBasicParsing -TimeoutSec 10
            if ($answer.StatusCode -eq 200 -and (Get-PortOwner $LivePort)) { return }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    $alive = @(Get-RunningParts | ForEach-Object { $_.Name })
    $dead = @($parts | ForEach-Object { $_.name } | Where-Object { $alive -notcontains $_ })
    if ($dead) { throw "Did not start: $($dead -join ', '). The reason is in storage\logs, in the files that start with that name." }
    throw 'The server started but does not answer. Look in storage\logs, in web-errors.log and in the newest laravel file.'
}

# One line about where photos are. Fanvoy runs already, so nothing here may stop it or take long.
function Show-PhotoPlace {
    $answer = Join-Path $Logs 'photo-place.log'
    try {
        $process = Start-Process -FilePath $php -ArgumentList 'artisan fanvoy:storage-check --brief --no-ansi' -WorkingDirectory $Project -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $answer -RedirectStandardError (Join-Path $Logs 'photo-place-errors.log')
        if ($process.WaitForExit(10000)) {
            $line = Get-Content -LiteralPath $answer -Encoding UTF8 | Where-Object { $_ -match '^Photos and videos' } | Select-Object -First 1
            if ($line) { Write-Host $line; return }
        } else { $process.Kill() }
    } catch { }
    Write-Host 'Photos and videos: could not find out in time where they are kept. To look: php artisan fanvoy:storage-check'
}

$databaseStarted = $false
try {
    $php = Find-Php
    if (-not (Test-Path -LiteralPath (Join-Path $Project 'vendor\autoload.php'))) { throw 'The server is not installed yet. Follow "First time" in README.md.' }
    if (-not (Test-Path -LiteralPath (Join-Path $Project '.env'))) { throw 'The file .env is missing. Follow "First time" in README.md.' }
    foreach ($name in 'APP_KEY', 'REVERB_APP_KEY', 'REVERB_APP_SECRET') {
        if (-not (Get-EnvValue $name)) { throw "$name is empty in .env. Follow `"First time`" in README.md." }
    }
    if (@(Get-RunningParts).Count) { throw 'Fanvoy is already running. To start again, use stop.cmd first.' }
    Assert-PortFree $Port '-Port'
    Assert-PortFree $LivePort '-LivePort'
    if (-not $Address) { $Address = Find-Address }
    $phonesCanReach = [bool]$Address
    if (-not $phonesCanReach) { $Address = '127.0.0.1' }

    $databaseStarted = Start-Database

    # Only for the programs started below. These win over the same names in .env.
    $env:PHP_INI_SCAN_DIR = Join-Path $Project 'php'
    $env:APP_URL = "http://${Address}:$Port"
    $env:DB_HOST = '127.0.0.1'
    $env:DB_PORT = "$DatabasePort"
    $env:REVERB_HOST = '127.0.0.1'
    $env:REVERB_PORT = "$LivePort"
    $env:REVERB_SCHEME = 'http'
    # Sign-in codes are written to a file of their own, only on a test server that sends no email.
    $codesInLog = (Get-EnvValue 'APP_ENV') -eq 'local' -and (Get-EnvValue 'MAIL_MAILER') -eq 'log'
    if ($codesInLog) { $env:MAIL_LOG_CHANNEL = 'mail' }
    # Old codes have no use.
    if (Test-Path -LiteralPath $CodesLog) { Remove-Item -LiteralPath $CodesLog -Confirm:$false }

    Push-Location $Project
    try { & $php artisan migrate --force --no-interaction } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw 'The database could not be updated. The reason is above.' }

    # Not "artisan serve": that opens a second program which stays behind when the first one is stopped.
    $router = Join-Path $Project 'vendor\laravel\framework\src\Illuminate\Foundation\resources\server.php'
    # Only the web server gets php\web: it keeps compiled files in memory, the others load their files once anyway.
    $env:PHP_INI_SCAN_DIR = "$Project\php;$Project\php\web"
    Start-Part 'web' "-S 0.0.0.0:$Port `"$router`"" (Join-Path $Project 'public')
    $env:PHP_INI_SCAN_DIR = Join-Path $Project 'php'
    Start-Part 'live' "artisan reverb:start --host=0.0.0.0 --port=$LivePort"
    Start-Part 'worker' 'artisan queue:work --sleep=3 --memory=256'
    Start-Part 'scheduler' 'artisan schedule:work'
    Wait-UntilReady
} catch {
    Write-Host ''
    Write-Host "Fanvoy did not start. $($_.Exception.Message)" -ForegroundColor Red
    # Only undo what this run did.
    if ($parts.Count) { Stop-RunningParts }
    if ($databaseStarted) { Stop-Database $DatabaseFolder }
    exit 1
}

Write-Host ''
Write-Host "Fanvoy is running at http://${Address}:$Port" -ForegroundColor Green
if (-not $phonesCanReach) { Write-Host 'No home network was found, so phones cannot reach it. Connect to Wi-Fi, then stop and start again.' -ForegroundColor Yellow }
Write-Host ''
Write-Host 'Put these three lines in the file .env in the app folder (fanvoy-client), instead of the ones there, then restart Expo:'
Write-Host ''
Write-Host "EXPO_PUBLIC_API_URL=http://${Address}:$Port"
Write-Host "EXPO_PUBLIC_LIVE_URL=ws://${Address}:$LivePort"
Write-Host "EXPO_PUBLIC_LIVE_KEY=$(Get-EnvValue 'REVERB_APP_KEY')"
Write-Host ''
if ($codesInLog) { Write-Host 'Codes: no email is sent. To sign up or to replace a password, ask for a code in the app, then double-click scripts\last-code.cmd.' }
Write-Host "Moderation pages: http://${Address}:$Port/admin"
Show-PhotoPlace
Write-Host 'Logs: storage\logs'
Write-Host ''
Write-Host 'The phone must be on the same network as this computer.'
Write-Host 'Windows Firewall may ask for permission: allow PRIVATE networks only, never public ones.'
Write-Host 'You can close this window. Fanvoy keeps running until you double-click scripts\stop.cmd.'
