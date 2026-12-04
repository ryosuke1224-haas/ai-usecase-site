@echo off
setlocal EnableExtensions DisableDelayedExpansion

:mode_menu
set "weeklyArgs="
set "writer="
echo.
echo 1. Normal weekly run
echo 2. Explicit rerun
echo 3. Dry run
echo 4. Staging smoke test
echo 5. Open Admin Dashboard
echo 6. Exit
echo 7. On-demand articles
"%SystemRoot%\System32\choice.exe" /c 1234567 /n /m "Select a run mode [1-7]: "
set "selection=%ERRORLEVEL%"
if "%selection%"=="1" goto writer_menu
if "%selection%"=="2" (
  set "weeklyArgs=-- --rerun"
  goto writer_menu
)
if "%selection%"=="3" (
  set "weeklyArgs=-- --dry-run --rerun --max-candidates 2 --max-model-launches 10"
  goto writer_menu
)
if "%selection%"=="4" goto staging
if "%selection%"=="5" goto dashboard
if "%selection%"=="6" goto quit
if "%selection%"=="7" goto editorial
goto cancelled

:staging
echo Staging smoke can write to the verified atlas-staging project.
"%SystemRoot%\System32\choice.exe" /c YN /n /m "Are staging writes authorized for this run? [Y/N]: "
if not "%ERRORLEVEL%"=="1" goto mode_menu
set "weeklyArgs=-- --staging-smoke --allow-staging-writes"

:writer_menu
echo.
echo 1. Codex
echo 2. Cursor
echo 3. No external writer
echo 4. Back
"%SystemRoot%\System32\choice.exe" /c 1234 /n /m "Select a writer [1-4]: "
set "selection=%ERRORLEVEL%"
if "%selection%"=="4" goto mode_menu
if "%selection%"=="1" set "writer=codex"
if "%selection%"=="2" set "writer=cursor"
if "%selection%"=="3" set "writer=none"
if not defined writer goto cancelled
if "%writer%"=="none" if "%weeklyArgs%"=="-- --staging-smoke --allow-staging-writes" (
  echo Select Codex or Cursor for a staging smoke test.
  goto writer_menu
)
if "%writer%"=="codex" goto codex
if "%writer%"=="cursor" goto cursor
goto selected

:codex
"%SystemRoot%\System32\where.exe" /q $PATH:codex.exe
if not errorlevel 1 goto selected
"%SystemRoot%\System32\where.exe" /q $PATH:codex.ps1
if not errorlevel 1 goto selected
echo Codex CLI was not found on PATH. Install it or add it to PATH and retry.
exit /b 1

:cursor
"%SystemRoot%\System32\where.exe" /q $PATH:agent
if not errorlevel 1 goto selected
echo Cursor Agent CLI ^(agent^) was not found on PATH. Install it or add it to PATH and retry.
exit /b 1

:selected
endlocal & set "ATLAS_WEEKLY_ACTION=run" & set "ATLAS_WRITER=%writer%" & set "ATLAS_WEEKLY_ARGS=%weeklyArgs%" & exit /b 0

:editorial
endlocal & set "ATLAS_WEEKLY_ACTION=editorial" & set "ATLAS_WEEKLY_ARGS=" & exit /b 0

:dashboard
endlocal & set "ATLAS_WEEKLY_ACTION=dashboard" & set "ATLAS_WEEKLY_ARGS=" & exit /b 0

:quit
endlocal & set "ATLAS_WEEKLY_ACTION=exit" & set "ATLAS_WEEKLY_ARGS=" & exit /b 0

:cancelled
echo Atlas Weekly selection cancelled or unavailable.
exit /b 1
