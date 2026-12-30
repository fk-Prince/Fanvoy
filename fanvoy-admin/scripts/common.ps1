# Shared by start.ps1 and stop.ps1. Made for Windows PowerShell 5.1.
$ErrorActionPreference = 'Stop'
$Project = Split-Path -Parent $PSScriptRoot
$Logs = Join-Path $Project 'logs'
$EnvFile = Join-Path $Project '.env'
# Which program start.ps1 has opened, so that stop.ps1 closes that one and nothing else.
$RunningFile = Join-Path $Project '.running\website.json'

# The website from the last start, if it is still the same program. Windows gives old numbers (PIDs) to new programs, so the
# start time and the file must match too.
function Get-RunningWebsite {
    if (-not (Test-Path -LiteralPath $RunningFile)) { return }
    $kept = Get-Content -LiteralPath $RunningFile -Raw | ConvertFrom-Json
    $process = Get-Process -Id $kept.id -ErrorAction SilentlyContinue
    if ($process -and $process.Path -eq $kept.path -and $process.StartTime.Ticks -eq [long]$kept.started) { return $process }
}

function Stop-Website {
    $process = Get-RunningWebsite
    if ($process) {
        Stop-Process -InputObject $process -Force
        if (-not $process.WaitForExit(10000)) { throw "Could not stop the website (process $($process.Id))." }
        Write-Host 'Stopped: website'
    }
    if (Test-Path -LiteralPath $RunningFile) { Remove-Item -LiteralPath $RunningFile -Confirm:$false }
}

# One value of an .env file, or nothing. Values are never shown on the screen.
function Get-EnvValue([string]$File, [string]$Name) {
    if (-not (Test-Path -LiteralPath $File)) { return '' }
    $line = [IO.File]::ReadAllLines($File) | Where-Object { $_ -match "^\s*(export\s+)?$Name\s*=" } | Select-Object -Last 1
    if (-not $line) { return '' }
    return ($line -replace '^[^=]*=', '' -replace '\s+#.*$', '').Trim().Trim('"', "'")
}

function Get-RequiredValue([string]$Name) {
    $value = Get-EnvValue $EnvFile $Name
    if (-not $value) { throw "$Name is missing in the file .env. Copy its line from .env.example." }
    return $value
}

# Fills a value that is missing or empty. A value that is there is never changed, and neither is any other line.
function Add-EnvValue([string]$File, [string]$Name, [string]$Value) {
    if (Get-EnvValue $File $Name) { return }
    $utf8 = New-Object Text.UTF8Encoding($false, $true) # Stops at a file that is not UTF-8, instead of breaking it.
    $bytes = [IO.File]::ReadAllBytes($File)
    $text = $utf8.GetString($bytes)
    $newLine = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    $empty = [regex]"(?m)^([ \t]*(?:export[ \t]+)?$Name[ \t]*=)[^\r\n]*"
    if ($empty.IsMatch($text)) { $text = $empty.Replace($text, "`${1}$Value") }
    else {
        if ($text -and -not $text.EndsWith("`n")) { $text += $newLine }
        $text += "$newLine$Name=$Value$newLine"
    }
    # First whole beside it, then swapped: a power cut never leaves half a file.
    $beside = "$File.new"
    [IO.File]::WriteAllBytes($beside, $utf8.GetBytes($text))
    [IO.File]::Replace($beside, $File, [NullString]::Value)
}

function New-Secret {
    $bytes = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($bytes) } finally { $random.Dispose() }
    # Letters in front, so that nothing can take it for a number.
    return 'fv' + -join ($bytes | ForEach-Object { $_.ToString('x2') })
}
