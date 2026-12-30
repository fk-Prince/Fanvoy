# Asks for the four values from Supabase, writes them into .env and checks that photos can be kept there. When they are
# filled in already, it only checks. Double-click connect-supabase.cmd. README.md, "Photos in Supabase", says where to find the values.
param([int]$DatabasePort = 0, [switch]$NoCheck)
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $DatabasePort) { $DatabasePort = $FanvoyDatabasePort }

function Read-Value([string]$Question, [string]$Pattern, [string]$Problem, [switch]$Hidden) {
    while ($true) {
        if ($Hidden) {
            $typed = Read-Host "$Question (you will not see it)" -AsSecureString
            $value = (New-Object System.Net.NetworkCredential('', $typed)).Password.Trim()
        } else { $value = (Read-Host $Question).Trim() }
        if ($value -match $Pattern) { return $value }
        Write-Host $Problem -ForegroundColor Yellow
    }
}

# Changes only the given lines. Written to a second file first, so that a full disk or a power cut never leaves half a .env.
function Set-EnvValues([System.Collections.IDictionary]$Values) {
    $file = Join-Path $Project '.env'
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($line in [IO.File]::ReadAllLines($file)) {
        if (-not ($Values.Keys | Where-Object { $line -match "^\s*$_\s*=" })) { $lines.Add($line) }
    }
    foreach ($name in $Values.Keys) { $lines.Add("$name=$($Values[$name])") }
    $new = "$file.new"
    try {
        [IO.File]::WriteAllLines($new, $lines, (New-Object Text.UTF8Encoding($false)))
        # Windows PowerShell turns a plain $null into an empty text here, which is refused.
        [IO.File]::Replace($new, $file, [NullString]::Value)
    } finally {
        # It holds secrets too.
        if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Confirm:$false }
    }
}

try {
    if (-not (Test-Path -LiteralPath (Join-Path $Project '.env'))) { throw 'The file .env is missing. Follow "First time" in README.md.' }
    $names = 'SUPABASE_S3_ENDPOINT', 'SUPABASE_S3_REGION', 'SUPABASE_S3_KEY', 'SUPABASE_S3_SECRET'
    $isFilled = -not ($names | Where-Object { -not (Get-EnvValue $_) })
    if ($isFilled) { Write-Host 'Supabase is filled in already. Checking it.' } else {
        Write-Host 'Copy these from supabase.com: your project, then Storage, then the settings for S3.'
        Write-Host 'To paste in this window, press the right mouse button.'
        Write-Host ''
        $values = [ordered]@{}
        $values['SUPABASE_S3_ENDPOINT'] = Read-Value 'Endpoint' '^https://[a-z0-9.-]+\.supabase\.co/storage/v1/s3/?$' 'That is not the endpoint. It starts with https:// and ends with /storage/v1/s3.'
        $values['SUPABASE_S3_REGION'] = Read-Value 'Region' '^[a-z0-9-]+$' 'That is not a region. It looks like ap-southeast-1.'
        $values['SUPABASE_S3_KEY'] = Read-Value 'Access key ID' '^[A-Za-z0-9]{16,128}$' 'That is not an access key ID. It has only letters and numbers.'
        $values['SUPABASE_S3_SECRET'] = Read-Value 'Secret access key' '^[A-Za-z0-9+/=_-]{32,256}$' 'That is not a secret access key. Copy it again, without spaces.' -Hidden
        $values['SUPABASE_BUCKET'] = Read-Value 'Name of the bucket' '^[a-z0-9][a-z0-9_-]{1,62}$' 'Use the name you gave the bucket, such as fanvoy.'
        Set-EnvValues $values
        Write-Host ''
        Write-Host 'Saved on this computer.' -ForegroundColor Green
    }
    if ($NoCheck) { exit 0 }
    if (-not (Get-NetTCPConnection -LocalPort $DatabasePort -State Listen -ErrorAction SilentlyContinue)) {
        throw 'Fanvoy is not running, so nothing was checked. Double-click scripts\start.cmd, then this file again.'
    }
    $php = Find-Php
    # As start.ps1 does. These win over the same names in .env.
    $env:PHP_INI_SCAN_DIR = Join-Path $Project 'php'
    $env:DB_HOST = '127.0.0.1'
    $env:DB_PORT = "$DatabasePort"
    Push-Location $Project
    try { & $php -d display_startup_errors=0 artisan fanvoy:storage-check --no-interaction; $result = $LASTEXITCODE } finally { Pop-Location }
    if (-not $isFilled) { Write-Host ''; Write-Host 'Now double-click scripts\stop.cmd, then scripts\start.cmd.' }
    if ($result -ne 0) { Write-Host 'To type the values again, empty the SUPABASE lines in .env, or ask for help.' }
    exit $result
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
