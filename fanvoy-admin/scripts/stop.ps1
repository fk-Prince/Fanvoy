# Stops the website that start.ps1 started. Nothing else.
. (Join-Path $PSScriptRoot 'common.ps1')
try {
    Stop-Website
    Write-Host 'The admin website is stopped.' -ForegroundColor Green
} catch {
    Write-Host "It was not stopped. $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
