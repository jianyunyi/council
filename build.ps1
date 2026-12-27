param(
    [ValidateSet('app', 'dev', 'build')]
    [string]$Mode = 'app'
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
    if ($LASTEXITCODE -ne 0) { throw "Tauri dev 失败，退出码 $LASTEXITCODE" }
    exit 0
}

if ($Mode -eq 'build') {
    & npm run tauri -- build
    if ($LASTEXITCODE -ne 0) { throw "Tauri build 失败，退出码 $LASTEXITCODE" }
    exit 0
}

# Mode 'app': build release GUI binary if missing/outdated, launch detached, and exit PowerShell cleanly.
$releaseDir = Join-Path $PSScriptRoot 'src-tauri\target\release'
$releaseExe = Join-Path $releaseDir 'council.exe'
$needBuild = -not (Test-Path -LiteralPath $releaseExe)

if (-not $needBuild) {
    $exeTime = (Get-Item -LiteralPath $releaseExe).LastWriteTimeUtc
    $watchPaths = @('src', 'engine', 'adapter', 'src-tauri\src', 'index.html', 'package.json', 'src-tauri\tauri.conf.json')
    foreach ($rel in $watchPaths) {
        $full = Join-Path $PSScriptRoot $rel
        if (-not (Test-Path -LiteralPath $full)) { continue }
        $newer = Get-ChildItem -LiteralPath $full -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.LastWriteTimeUtc -gt $exeTime } |
            Select-Object -First 1
        if ($newer) {
            $needBuild = $true
            break
        }
    }
}

if ($needBuild) {
    & npm run tauri -- build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "Tauri app 构建失败，退出码 $LASTEXITCODE" }
}

if (-not (Test-Path -LiteralPath $releaseExe)) {
    throw "未找到桌面程序可执行文件: $releaseExe"
}

Start-Process -FilePath $releaseExe -WorkingDirectory $releaseDir
