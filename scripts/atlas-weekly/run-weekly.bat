@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0..\.."
if errorlevel 1 exit /b 1
call "%~dp0select-run-options.bat"
if errorlevel 1 goto menu_error
if "%ATLAS_WEEKLY_ACTION%"=="exit" goto done
if "%ATLAS_WEEKLY_ACTION%"=="dashboard" goto dashboard
if "%ATLAS_WEEKLY_ACTION%"=="editorial" goto editorial
if not "%ATLAS_WEEKLY_ACTION%"=="run" goto menu_error

call npm.cmd run atlas:weekly %ATLAS_WEEKLY_ARGS%
set "weeklyExit=%ERRORLEVEL%"
echo.
echo Atlas Weekly exited with code %weeklyExit%.
pause
popd
exit /b %weeklyExit%

:editorial
call npm.cmd exec --offline -- tsx scripts/atlas-weekly/editorial-menu.ts
set "weeklyExit=%ERRORLEVEL%"
pause
popd
exit /b %weeklyExit%

:dashboard
start "" "https://aiusecaseatlas.com/admin/project"
goto done

:menu_error
pause
popd
exit /b 1

:done
popd
exit /b 0
