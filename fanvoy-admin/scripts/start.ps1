# Starts the Fanvoy admin website on this computer. Double-click start.cmd, or:
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 [-NoBrowser]
# The port and the address of the Fanvoy server are in .env.
param(
    [switch]$NoBrowser,
    # The folder of the Fanvoy server, when it is not beside this one.
    [string]$ServerFolder = ''
)
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $ServerFolder) { $ServerFolder = Join-Path (Split-Path -Parent $Project) 'fanvoy-server' }

function Find-Node {
    $found = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $found) { throw 'Node.js was not found. Install it from nodejs.org (version 24 or 26), then try again.' }
    $version = [version]((& $found.Source --version) -replace '^v', '')
    if ($version -lt [version]'22.22.3') { throw "Node.js $version is too old. Install version 24 or 26 from nodejs.org, then try again." }
    return $found.Source
}

function Get-PortOwner([int]$Number) {
    $listener = Get-NetTCPConnection -LocalPort $Number -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) { return "$((Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue).ProcessName) (process $($listener.OwningProcess))" }
}

# npm and Nuxt write to the error output even when all is well. Only their result counts.
function Invoke-Step([string]$What, [scriptblock]$Command) {
    Write-Host "$What. This can take a few minutes."
    Push-Location $Project
    $ErrorActionPreference = 'Continue'
    try { & $Command 2>&1 | Out-File -LiteralPath (Join-Path $Logs 'build.log') -Encoding utf8; $result = $LASTEXITCODE } finally { Pop-Location }
    if ($result -ne 0) { throw "$What did not work. The reason is in logs\build.log." }
}

function Test-BuildNeeded {
    $made = Join-Path $Project '.output\nitro.json'
    if (-not (Test-Path -LiteralPath $made)) { return $true }
    $since = (Get-Item -LiteralPath $made).LastWriteTimeUtc
    $sources = 'app', 'server', 'shared', 'public', 'nuxt.config.ts', 'package.json' | ForEach-Object { Join-Path $Project $_ }
    return [bool](Get-ChildItem -LiteralPath $sources -Recurse -File | Where-Object { $_.LastWriteTimeUtc -gt $since } | Select-Object -First 1)
}

# The secret text that this website and the Fanvoy server share. Without it all visitors share one limit for logging in.
function Set-SharedKey {
    $serverEnv = Join-Path $ServerFolder '.env'
    $ours = Get-EnvValue $EnvFile 'NUXT_ADMIN_SITE_KEY'
    $theirs = Get-EnvValue $serverEnv 'ADMIN_SITE_KEY'
    if (-not $ours) {
        $ours = if ($theirs) { $theirs } else { New-Secret }
        Add-EnvValue $EnvFile 'NUXT_ADMIN_SITE_KEY' $ours
    }
    if (-not (Test-Path -LiteralPath $serverEnv)) {
        return 'The Fanvoy server was not found beside this folder. Copy the text after NUXT_ADMIN_SITE_KEY= in the .env here to ADMIN_SITE_KEY= in the .env of the server.'
    }
    if (-not $theirs) {
        try { Add-EnvValue $serverEnv 'ADMIN_SITE_KEY' $ours }
        catch { return 'ADMIN_SITE_KEY could not be added to the .env of the Fanvoy server. Copy the text after NUXT_ADMIN_SITE_KEY= in the .env here, and put ADMIN_SITE_KEY= in front of it there.' }
        return 'Added the line ADMIN_SITE_KEY to the .env of the Fanvoy server. If that server is running, stop and start it once.'
    }
    if ($theirs -cne $ours) { return 'ADMIN_SITE_KEY in the .env of the Fanvoy server is not the same as NUXT_ADMIN_SITE_KEY in the .env here. Nothing was changed. Make them the same.' }
}

$started = $false
$notes = @()
try {
    $node = Find-Node
    if (Get-RunningWebsite) { throw 'It is already running. To start again, use stop.cmd first.' }
    if (-not (Test-Path -LiteralPath $EnvFile)) { Copy-Item -LiteralPath (Join-Path $Project '.env.example') -Destination $EnvFile }
    $Port = [int](Get-RequiredValue 'PORT')
    $api = Get-RequiredValue 'NUXT_API_URL'
    $owner = Get-PortOwner $Port
    if ($owner) { throw "Port $Port is already used by $owner. Nothing was closed. Close that program yourself, or put another number after PORT= in .env." }
    $null = New-Item -ItemType Directory -Force -Path $Logs, (Split-Path -Parent $RunningFile)

    Add-EnvValue $EnvFile 'NUXT_APP_SECRET' (New-Secret)
    # An .env from before these settings gets the values of .env.example.
    foreach ($name in 'NUXT_LOCAL_ONLY', 'NUXT_LONGEST_BODY') { Add-EnvValue $EnvFile $name (Get-EnvValue (Join-Path $Project '.env.example') $name) }
    $notes += @(Set-SharedKey)

    if (-not (Test-Path -LiteralPath (Join-Path $Project 'node_modules\nuxt'))) { Invoke-Step 'Getting the parts of the website' { npm.cmd ci --no-audit --no-fund } }
    if (Test-BuildNeeded) { Invoke-Step 'Preparing the website' { npm.cmd run build } }

    # Only this computer can open it. A password must not travel through a network without https.
    $env:HOST = '127.0.0.1'
    $env:PORT = "$Port"
    $env:NODE_ENV = 'production'
    $process = Start-Process -FilePath $node -ArgumentList '--env-file=.env', '.output\server\index.mjs' -WorkingDirectory $Project -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $Logs 'website.log') -RedirectStandardError (Join-Path $Logs 'website-errors.log')
    $started = $true
    @{ id = $process.Id; path = $node; started = "$($process.StartTime.Ticks)" } | ConvertTo-Json | Set-Content -LiteralPath $RunningFile -Encoding UTF8

    $ready = $false
    $end = (Get-Date).AddSeconds(30)
    while (-not $ready -and (Get-Date) -lt $end) {
        if ($process.HasExited) { throw 'The reason is in logs\website-errors.log.' }
        try { $ready = (Invoke-WebRequest -Uri "http://127.0.0.1:$Port/sign-in" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { Start-Sleep -Milliseconds 400 }
    }
    if (-not $ready) { throw 'It started but does not answer. Look in logs\website-errors.log.' }
} catch {
    Write-Host ''
    Write-Host "The admin website did not start. $($_.Exception.Message)" -ForegroundColor Red
    # Only undo what this run did.
    if ($started) { Stop-Website }
    exit 1
}

try { $null = Invoke-WebRequest -Uri "$api/up" -UseBasicParsing -TimeoutSec 5 } catch { $notes += 'The Fanvoy server does not answer yet. Start it with scripts\start.cmd in the folder fanvoy-server. Logging in needs it.' }

Write-Host ''
Write-Host "The admin website is running at http://localhost:$Port" -ForegroundColor Green
foreach ($note in $notes) { if ($note) { Write-Host ''; Write-Host $note -ForegroundColor Yellow } }
Write-Host ''
Write-Host 'Only this computer can open it.'
Write-Host 'You can close this window. The website keeps running until you double-click scripts\stop.cmd.'
if (-not $NoBrowser) { Start-Process "http://localhost:$Port" }
