param(
    [ValidateSet('app', 'dev', 'build')]
    [string]$Mode = 'app'
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$releaseDir = Join-Path $PSScriptRoot 'src-tauri\target\release'
$releaseExe = Join-Path $releaseDir 'council.exe'

function Test-CouncilGuiExecutable {
    param([string]$ExecutablePath)

    $reader = [System.IO.BinaryReader]::new([System.IO.File]::OpenRead($ExecutablePath))
    try {
        $reader.BaseStream.Position = 0x3c
        $peOffset = $reader.ReadUInt32()
        # PE signature, COFF header, then Subsystem in the optional header.
        $reader.BaseStream.Position = $peOffset + 4 + 20 + 68
        return $reader.ReadUInt16() -eq 2
    } catch [System.IO.EndOfStreamException] {
        return $false
    } finally {
        $reader.Dispose()
    }
}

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

function Test-CouncilAppNeedsBuild {
    if (-not (Test-Path -LiteralPath $releaseExe)) { return $true }
    # Restored console builds may have a newer timestamp than the source checkout.
    if (-not (Test-CouncilGuiExecutable -ExecutablePath $releaseExe)) { return $true }
    $exeTime = (Get-Item -LiteralPath $releaseExe).LastWriteTimeUtc
    $watchPaths = @('src', 'engine', 'adapter', 'src-tauri\src', 'index.html', 'package.json', 'src-tauri\tauri.conf.json', 'src-tauri\Cargo.toml', 'src-tauri\Cargo.lock')
    foreach ($rel in $watchPaths) {
        $full = Join-Path $PSScriptRoot $rel
        if (-not (Test-Path -LiteralPath $full)) { continue }
        $newer = Get-ChildItem -LiteralPath $full -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.LastWriteTimeUtc -gt $exeTime } |
            Select-Object -First 1
        if ($newer) { return $true }
    }
    return $false
}

if ($Mode -eq 'build') {
    & npm run tauri -- build
    if ($LASTEXITCODE -ne 0) { throw "Tauri build 失败，退出码 $LASTEXITCODE" }
} elseif (Test-CouncilAppNeedsBuild) {
    & npm run tauri -- build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "Tauri app 构建失败，退出码 $LASTEXITCODE" }
}

if (-not (Test-Path -LiteralPath $releaseExe)) {
    throw "未找到桌面程序可执行文件: $releaseExe"
}

if (-not (Test-CouncilGuiExecutable -ExecutablePath $releaseExe)) {
    throw 'Council 生产程序必须使用 Windows GUI 子系统，以免启动时弹出控制台。'
}
if ($Mode -eq 'app') {
    Start-Process -FilePath $releaseExe -WorkingDirectory $releaseDir -WindowStyle Normal
}
