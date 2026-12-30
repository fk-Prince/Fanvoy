# Stops what start.ps1 started, and Fanvoy's own database. Nothing else.
# -KeepDatabase leaves the database running.
param([switch]$KeepDatabase, [string]$DatabaseFolder = '')
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $DatabaseFolder) { $DatabaseFolder = $FanvoyDatabaseFolder }
try {
    Stop-RunningParts
    if ($KeepDatabase) { Write-Host 'The database was left as it is.' } else { Stop-Database $DatabaseFolder }
    Write-Host 'Fanvoy is stopped.' -ForegroundColor Green
} catch {
    Write-Host "Not everything was stopped. $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
