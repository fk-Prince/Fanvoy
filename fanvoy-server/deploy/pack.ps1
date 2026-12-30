# Makes fanvoy-<date>.tar.gz beside the project folders. Made for Windows PowerShell 5.1. Double-click pack.cmd.
param([string]$Into = '')
$ErrorActionPreference = 'Stop'
$projects = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $Into) { $Into = $projects }
$file = Join-Path $Into ('fanvoy-' + (Get-Date -Format 'yyyy-MM-dd-HHmm') + '.tar.gz')
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
if (-not (Test-Path -LiteralPath $tar)) { throw 'tar.exe was not found. It is part of Windows 10 and 11.' }
foreach ($name in 'fanvoy-server\artisan', 'fanvoy-admin\package-lock.json') {
    if (-not (Test-Path -LiteralPath (Join-Path $projects $name))) { throw "$name was not found in $projects." }
}
# Secrets, photos of people, logs and whatever the server installs or makes itself.
$without = '.env', '.env.local', '.env.*.local', '.env.production', 'node_modules', 'vendor', '.nuxt', '.output', '.running', '.git', '.claude', 'logs', '*.log',
    'fanvoy-server/storage', 'fanvoy-server/bootstrap/cache/*.php', 'fanvoy-server/.phpunit*', 'fanvoy-server/public/storage'
$options = @($without | ForEach-Object { '--exclude'; $_ })
& $tar -czf $file -C $projects @options 'fanvoy-server' 'fanvoy-admin'
if ($LASTEXITCODE -ne 0) { throw 'Packing did not work.' }
$secrets = @(& $tar -tzf $file | Where-Object { $_ -match '(^|/)\.env(\.[^/]*)?$' -and $_ -notmatch '/\.env\.example$' })
if ($secrets.Count) { Remove-Item -LiteralPath $file -Confirm:$false; throw "Stopped, because secrets would have been in it: $($secrets -join ', ')" }
Write-Host "Made $file ($([math]::Round((Get-Item -LiteralPath $file).Length / 1MB, 1)) MB)" -ForegroundColor Green
Write-Host 'Copy it to the server, then follow deploy\README.md.'
