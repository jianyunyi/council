param(
    [ValidateSet('dev', 'build')]
    [string]$Mode = 'dev'
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$binDirectory = Join-Path $PSScriptRoot 'src-tauri\bin'
New-Item -ItemType Directory -Force -Path $binDirectory | Out-Null

Push-Location (Join-Path $PSScriptRoot 'engine')
try {
    & go build -trimpath -o (Join-Path $binDirectory 'council-engine.exe') .
    if ($LASTEXITCODE -ne 0) { throw 'Go 引擎构建失败' }
}
finally {
    Pop-Location
}

$nodePath = (Get-Command node).Source
Copy-Item -LiteralPath $nodePath -Destination (Join-Path $binDirectory 'node.exe') -Force

if ($Mode -eq 'dev') {
    & npm run tauri -- dev
}
else {
    & npm run tauri -- build
}
if ($LASTEXITCODE -ne 0) { throw "Tauri $Mode 失败，退出码 $LASTEXITCODE" }
