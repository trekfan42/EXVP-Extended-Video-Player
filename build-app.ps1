# EXVP Build Script for Aurora R16 (VS 2026 + NDI 6)

$env:MSBUILD_PATH = "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\MSBuild\Current\Bin\MSBuild.exe"
$env:MSVS_VERSION = "2022"
$env:GYP_MSVS_OVERRIDE_PATH = "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools"
$env:NDI_SDK_DIR = "C:\Program Files\NDI\NDI 6 SDK"

# Electron ABI Targeting
$env:npm_config_target = "40.6.1"
$env:npm_config_arch = "x64"
$env:npm_config_disturl = "https://electronjs.org/headers"
$env:npm_config_runtime = "electron"
$env:npm_config_build_from_source = "true"

Write-Host "Starting Production Build for EXVP..." -ForegroundColor Cyan

# 1. Install Dependencies
Write-Host "Installing dependencies..." -ForegroundColor Yellow
npm install

# 2. Rebuild Native Modules (Force grandiose for NDI 6)
Write-Host "Rebuilding native modules (grandiose)..." -ForegroundColor Yellow
npx electron-rebuild -v 40.6.1 -f -m node_modules/grandiose

# 3. Build Web Application and Package EXE
Write-Host "Building and Packaging EXE..." -ForegroundColor Yellow
npm run build

Write-Host "Build Complete! Check the 'release' folder." -ForegroundColor Green
