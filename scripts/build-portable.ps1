# Builds a self-contained portable distribution of WEB into dist\WEB-portable\ and dist\WEB-portable.zip
# Compatible with Windows PowerShell 5.1. Never copies personal data/, cache/, src-tauri/, or .git/.
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$DistRoot = Join-Path $Root 'dist'
$OutDir = Join-Path $DistRoot 'WEB-portable'
$ZipPath = Join-Path $DistRoot 'WEB-portable.zip'

Write-Host "=== Building WEB Portable Package ===" -ForegroundColor Cyan

$ExePath = Join-Path $Root 'WEB.exe'
if (-not (Test-Path $ExePath)) {
  throw "WEB.exe not found in $Root. Run 'cargo build --release' and copy WEB.exe first."
}

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd -or -not (Test-Path $NodeCmd.Source)) {
  throw "System node.exe not found in PATH."
}
$NodeSrc = $NodeCmd.Source
Write-Host "Using bundled node.exe from: $NodeSrc"

# Clean previous output
if (Test-Path $OutDir) { Remove-Item -Recurse -Force $OutDir }
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'bin') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'data') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'cache') | Out-Null

# Core executable & runtime binaries
Copy-Item -Path $ExePath -Destination (Join-Path $OutDir 'WEB.exe')
Copy-Item -Path $NodeSrc -Destination (Join-Path $OutDir 'bin\node.exe')

$YtDlpSrc = Join-Path $Root 'bin\yt-dlp.exe'
if (Test-Path $YtDlpSrc) {
  Copy-Item -Path $YtDlpSrc -Destination (Join-Path $OutDir 'bin\yt-dlp.exe')
}

# Backend & frontend code
foreach ($f in @('server.js', 'package.json', 'package-lock.json')) {
  $src = Join-Path $Root $f
  if (Test-Path $src) { Copy-Item -Path $src -Destination (Join-Path $OutDir $f) }
}

# Personal relay.txt is intentionally NEVER bundled into public releases!

Copy-Item -Recurse -Force -Path (Join-Path $Root 'lib') -Destination (Join-Path $OutDir 'lib')
Copy-Item -Recurse -Force -Path (Join-Path $Root 'public') -Destination (Join-Path $OutDir 'public')

# Copy runtime node_modules (skip heavy dev-only @tauri-apps if present to keep ZIP lean!)
$NmSrc = Join-Path $Root 'node_modules'
$NmDst = Join-Path $OutDir 'node_modules'
New-Item -ItemType Directory -Force -Path $NmDst | Out-Null
Get-ChildItem -Path $NmSrc -Force | Where-Object { $_.Name -notin @('@tauri-apps', '.bin', '.cache') } | ForEach-Object {
  Copy-Item -Recurse -Force -Path $_.FullName -Destination (Join-Path $NmDst $_.Name)
}

# Clean Russian README.txt
$ReadmeContent = @"
WEB v0.3.0 — Портативный музыкальный плеер (SoundCloud + Spotify, Zero-VPN)
=============================================================================

Запуск:
  1. Распакуй весь архив в любую папку (например, D:\WEB\).
  2. Запусти WEB.exe.
  3. Ничего дополнительно устанавливать не нужно — Node.js (bin\node.exe) и
     yt-dlp (bin\yt-dlp.exe) уже встроены внутрь папки.

Хранение данных:
  - Все твои лайки, плейлисты, настройки, обложки, кастомные фоны и офлайн-треки
    сохраняются локально в папке data\ рядом с WEB.exe.
  - Временный кэш хранится в cache\ и автоматически ограничивается по размеру
    (также его можно очистить в Настройках -> Оформление -> Кэш и хранилище).

Сеть / Zero-VPN:
  - Работает без VPN из коробки (встроенный локальный IPv4 DoH + самообучающийся DPI-обход).
  - При желании можно переключить режим (Локальный / Прямой / Relay / Proxy)
    в Настройках -> Сеть.

Горячие клавиши:
  - Пробел — плей / пауза
  - Стрелки влево / вправо — перемотка ±5 сек
  - Ctrl + K — быстрый поиск
  - Ctrl + Alt + Space / Left / Right — глобальное управление поверх игр и окон
"@
[System.IO.File]::WriteAllText((Join-Path $OutDir 'README.txt'), $ReadmeContent, [System.Text.UTF8Encoding]::new($false))

# Verify no personal data or relay.txt accidentally leaked
$Leaked = Get-ChildItem -Path (Join-Path $OutDir 'data') -Force -ErrorAction SilentlyContinue
if ($Leaked) {
  throw "Unexpected files found in portable data/ directory!"
}
if (Test-Path (Join-Path $OutDir 'relay.txt')) {
  throw "Personal relay.txt leaked into portable package!"
}

# Pack ZIP cleanly using .NET ZipFile (fast & reliable in PS 5.1)
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($OutDir, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $true)

$DirBytes = (Get-ChildItem -Path $OutDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
$ZipBytes = (Get-Item $ZipPath).Length
$ZipHash = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash

Write-Host ""
Write-Host ("Portable folder : {0} ({1:N1} MB)" -f $OutDir, ($DirBytes / 1MB)) -ForegroundColor Green
Write-Host ("Portable ZIP    : {0} ({1:N1} MB)" -f $ZipPath, ($ZipBytes / 1MB)) -ForegroundColor Green
Write-Host ("ZIP SHA256      : {0}" -f $ZipHash) -ForegroundColor DarkGray
