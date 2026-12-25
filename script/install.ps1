# Instalador de L.U.N.E.S. para Windows (CLI/TUI + servidor).
# Uso:  powershell -ExecutionPolicy Bypass -File script\install.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Write-Host "L.U.N.E.S. install · $root" -ForegroundColor Cyan

if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
  throw "Bun no está instalado. Instálalo desde https://bun.sh y vuelve a ejecutar."
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Warning "Node.js no está instalado: la app de escritorio no se podrá compilar (la CLI/TUI sí funcionan)."
}

Push-Location $root
try {
  Write-Host "→ instalando dependencias del monorepo…"
  bun install
  if ($LASTEXITCODE -ne 0) { throw "bun install falló" }

  $binDir = Join-Path $env:USERPROFILE "bin"
  New-Item -ItemType Directory -Force $binDir | Out-Null
  $launcher = Join-Path $binDir "lunes.cmd"
  @"
@echo off
bun run "$root\packages\cli\src\main.ts" %*
"@ | Set-Content -Encoding ASCII $launcher
  Write-Host "→ launcher instalado en $launcher" -ForegroundColor Green

  $path = [Environment]::GetEnvironmentVariable("Path", "User")
  if ($path -notlike "*$binDir*") {
    [Environment]::SetEnvironmentVariable("Path", "$path;$binDir", "User")
    Write-Host "→ añadido $binDir al PATH del usuario (reinicia la terminal)" -ForegroundColor Yellow
  }

  Write-Host "`nListo. Prueba:  lunes --version   ·   lunes   (TUI)   ·   lunes serve" -ForegroundColor Green
  Write-Host "Escritorio:  cd apps\desktop; npm install; npm run build:win" -ForegroundColor DarkGray
} finally {
  Pop-Location
}
