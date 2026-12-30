# Asks for an email address and prints a link with which that person makes an account on the admin website.
# Double-click invite-admin.cmd, or: powershell -ExecutionPolicy Bypass -File scripts\invite-admin.ps1 [-Email you@example.com] [-Role moderator]
param([string]$Email = '', [ValidateSet('owner', 'moderator')][string]$Role = 'owner', [int]$DatabasePort = 0)
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $DatabasePort) { $DatabasePort = $FanvoyDatabasePort }
try {
    if (-not $Email) { $Email = Read-Host 'Email address of the new admin' }
    $Email = $Email.Trim()
    # The server checks it properly. This only keeps out what the command line would read as something else.
    if ($Email -notmatch '^[^\s"''-][^\s"'']*@[^\s"'']+$') { throw 'That is not an email address.' }
    if (-not (Get-NetTCPConnection -LocalPort $DatabasePort -State Listen -ErrorAction SilentlyContinue)) {
        throw 'Fanvoy is not running. Double-click scripts\start.cmd first, then try again.'
    }
    $php = Find-Php
    # As start.ps1 does. These win over the same names in .env.
    $env:PHP_INI_SCAN_DIR = Join-Path $Project 'php'
    $env:DB_HOST = '127.0.0.1'
    $env:DB_PORT = "$DatabasePort"
    Push-Location $Project
    try { & $php -d display_startup_errors=0 artisan fanvoy:invite-admin $Email "--role=$Role" --no-interaction } finally { Pop-Location }
    exit $LASTEXITCODE
} catch {
    Write-Host "No link was made. $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
