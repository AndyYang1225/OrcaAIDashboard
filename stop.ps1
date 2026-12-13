$ErrorActionPreference = 'Stop'
$state = Join-Path $PSScriptRoot '.runtime\control.json'
if (-not (Test-Path -LiteralPath $state)) {
    Write-Output 'The dashboard is already stopped.'
    exit 0
}
$token = (Get-Content -LiteralPath $state -Raw | ConvertFrom-Json).token
try {
    $null = Invoke-RestMethod -Uri 'http://127.0.0.1:48765/control/stop' -Method Post -Headers @{
        'X-Dashboard-Token' = $token
    } -TimeoutSec 5
    Write-Output 'Dashboard stopped.'
} catch [System.Net.WebException] {
    if ($_.Exception.Status -ne [System.Net.WebExceptionStatus]::ConnectFailure) { throw }
    Write-Output 'The dashboard is already stopped.'
}
