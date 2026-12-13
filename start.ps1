param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$url = 'http://127.0.0.1:48765'
$runtime = Join-Path $PSScriptRoot '.runtime'
$state = Join-Path $runtime 'control.json'

function Test-Dashboard {
    if (-not (Test-Path -LiteralPath $state)) { return $false }
    try {
        return (Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 1).service -eq 'orca-ai-dashboard'
    } catch {
        return $false
    }
}

if (-not (Test-Dashboard)) {
    $node = (Get-Command node.exe -CommandType Application).Source
    $null = Get-Command orca.exe -CommandType Application
    $null = New-Item -ItemType Directory -Path $runtime -Force
    $server = Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    while (-not (Test-Dashboard)) {
        if ($server.HasExited -or [DateTime]::UtcNow -ge $deadline) {
            throw "The dashboard could not start at $url. Confirm that the port is available."
        }
        Start-Sleep -Milliseconds 200
    }
}

Write-Output $url
if (-not $NoBrowser) { Start-Process $url }
