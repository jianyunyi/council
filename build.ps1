param(
    [ValidateSet('app', 'dev', 'build')]
    [string]$Mode = 'build'
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$binDir = Join-Path $PSScriptRoot 'src-tauri\bin'
New-Item -ItemType Directory -Force -Path $binDir | Out-Null

# 1. Build standalone Windows sociald.exe sidecar
& go build -trimpath -ldflags="-s -w" -o (Join-Path $binDir 'sociald.exe') ./cmd/sociald
if ($LASTEXITCODE -ne 0) { throw "sociald.exe build failed ($LASTEXITCODE)" }

if ($Mode -eq 'dev') {
    & npm run tauri -- dev
    if ($LASTEXITCODE -ne 0) { throw "tauri dev failed ($LASTEXITCODE)" }
    exit 0
}

# 2. Build Tauri desktop binary & NSIS installer
if ($Mode -eq 'build') {
    & npm run tauri -- build
} else {
    & npm run tauri -- build --no-bundle
}
if ($LASTEXITCODE -ne 0) { throw "tauri build failed ($LASTEXITCODE)" }

$exePath = Join-Path $PSScriptRoot 'src-tauri\target\release\council-social.exe'
if (-not (Test-Path -LiteralPath $exePath)) {
    throw "Missing desktop executable: $exePath"
}

# Verify Windows GUI subsystem (PE subsystem == 2, no console flash on launch)
$reader = [System.IO.BinaryReader]::new([System.IO.File]::OpenRead($exePath))
try {
    $reader.BaseStream.Position = 0x3c
    $peOffset = $reader.ReadUInt32()
    $reader.BaseStream.Position = $peOffset + 4 + 20 + 68
    $subsystem = $reader.ReadUInt16()
    if ($subsystem -ne 2) {
        throw "Expected Windows GUI subsystem (2), got $subsystem"
    }
} finally {
    $reader.Dispose()
}

Write-Host "Verified Windows GUI desktop build: $exePath"
