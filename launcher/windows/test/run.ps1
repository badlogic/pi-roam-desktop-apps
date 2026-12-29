# Runs the tests of launcher/windows. First: build.ps1 -Test. Needs Node 24 and the WebView2 Runtime.
# Installs apps named "PiTest..." for the person running it, on the real Desktop and Start menu, and removes them again.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
& obj/unit.exe
if ($LASTEXITCODE) { exit 1 }
node --test --test-concurrency=1 --test-force-exit --test-timeout=240000 test/install.test.mjs test/window.test.mjs test/files.test.mjs test/remove.test.mjs test/desktop.test.mjs
exit $LASTEXITCODE
