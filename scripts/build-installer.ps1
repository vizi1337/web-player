# Builds BOTH dist\WEB-portable.zip AND native Windows installer dist\WEB-Setup-<version>.exe
# Compatible with Windows PowerShell 5.1. Uses Tauri's bundled NSIS makensis.exe (or PATH).
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$DistRoot = Join-Path $Root 'dist'
$PortableDir = Join-Path $DistRoot 'WEB-portable'
$ZipPath = Join-Path $DistRoot 'WEB-portable.zip'
$NsiScript = Join-Path $PSScriptRoot 'installer.nsi'
$IconPath = Join-Path $Root 'src-tauri\icons\icon.ico'

# 1. Read version from package.json
$Pkg = Get-Content -Path (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json
$Version = [string]$Pkg.version
if (-not $Version) { throw "Could not read version from package.json" }
$SetupPath = Join-Path $DistRoot ("WEB-Setup-{0}.exe" -f $Version)

# 2. Build fresh, leak-checked portable package first
& (Join-Path $PSScriptRoot 'build-portable.ps1')
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
  throw "build-portable.ps1 failed with exit code $LASTEXITCODE"
}

# 3. Locate makensis.exe
$MakensisCandidates = @(
  (Join-Path $env:LOCALAPPDATA 'tauri\NSIS\makensis.exe'),
  'C:\Program Files (x86)\NSIS\makensis.exe',
  'C:\Program Files\NSIS\makensis.exe'
)
$Makensis = $null
foreach ($cand in $MakensisCandidates) {
  if ($cand -and (Test-Path $cand)) { $Makensis = $cand; break }
}
if (-not $Makensis) {
  $cmd = Get-Command makensis.exe -ErrorAction SilentlyContinue
  if ($cmd) { $Makensis = $cmd.Source }
}
if (-not $Makensis) {
  throw "makensis.exe not found! Install NSIS or run Tauri once so %LOCALAPPDATA%\tauri\NSIS\makensis.exe exists."
}

Write-Host ""
Write-Host "=== Compiling Windows Installer (NSIS) ===" -ForegroundColor Cyan
Write-Host "Compiler : $Makensis"
Write-Host "Version  : $Version"

if (Test-Path $SetupPath) { Remove-Item -Force $SetupPath }

$NsisArgs = @(
  '/INPUTCHARSET', 'UTF8',
  "/DVERSION=$Version",
  "/DSRCDIR=$PortableDir",
  "/DOUTFILE=$SetupPath",
  "/DICONFILE=$IconPath",
  $NsiScript
)
& $Makensis @NsisArgs
if ($LASTEXITCODE -ne 0) {
  throw "makensis.exe failed with exit code $LASTEXITCODE"
}

if (-not (Test-Path $SetupPath)) {
  throw "Expected installer not found at $SetupPath"
}

$SetupBytes = (Get-Item $SetupPath).Length
$SetupHash = (Get-FileHash -Path $SetupPath -Algorithm SHA256).Hash
$ZipBytes = (Get-Item $ZipPath).Length
$ZipHash = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash

Write-Host ""
Write-Host "=== Release Artifacts Ready ===" -ForegroundColor Green
Write-Host ("Installer    : {0} ({1:N1} MB)" -f $SetupPath, ($SetupBytes / 1MB)) -ForegroundColor Green
Write-Host ("Setup SHA256 : {0}" -f $SetupHash) -ForegroundColor DarkGray
Write-Host ("Portable ZIP : {0} ({1:N1} MB)" -f $ZipPath, ($ZipBytes / 1MB)) -ForegroundColor Green
Write-Host ("ZIP SHA256   : {0}" -f $ZipHash) -ForegroundColor DarkGray
