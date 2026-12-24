@echo off
rem L.U.N.E.S. launcher - requires Bun >= 1.4 on PATH.
setlocal
set "LUNES_ROOT=%~dp0.."
bun run "%LUNES_ROOT%\packages\cli\src\main.ts" %*
