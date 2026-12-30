# Shows the newest code, for signing up or for a new password, of a test server that writes its emails to a file (MAIL_MAILER=log, APP_ENV=local).
. (Join-Path $PSScriptRoot 'common.ps1')
if ((Get-EnvValue 'APP_ENV') -ne 'local' -or (Get-EnvValue 'MAIL_MAILER') -ne 'log') {
    Write-Host 'This only works on a test server: APP_ENV=local and MAIL_MAILER=log in .env.' -ForegroundColor Red
    exit 1
}
$code = $null
if (Test-Path -LiteralPath $CodesLog) {
    # The code stands alone on its line, see resources/views/mail/sign-in-code.blade.php.
    $code = Get-Content -LiteralPath $CodesLog | Where-Object { $_ -match '^\d{6}\s*$' } | Select-Object -Last 1
}
if (-not $code) {
    Write-Host 'No code yet. Start Fanvoy with start.cmd and ask for a code in the app first.'
    exit 1
}
Write-Host "Newest code: $($code.Trim())   (written at $((Get-Item -LiteralPath $CodesLog).LastWriteTime.ToString('HH:mm:ss')), works for 10 minutes, once)"
