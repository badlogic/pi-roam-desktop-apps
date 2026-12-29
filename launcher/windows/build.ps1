# Builds launcher/windows/obj/pi-app.exe. -Test builds what the tests need as well.
# Needs Visual Studio 2022 with C++ (or its Build Tools). Takes the WebView2 SDK from nuget.org once, pinned by its hash.
param([switch]$Test, [string]$Out = (Join-Path $PSScriptRoot 'obj'))
$ErrorActionPreference = 'Stop'
$Out = [IO.Path]::GetFullPath([IO.Path]::Combine($PWD, $Out))
Push-Location $PSScriptRoot
try {
$version = '1.0.4443.33'
$hash = 'A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B'

if (-not (Test-Path "sdk/$version/build/native/include/WebView2.h")) {
  New-Item -ItemType Directory -Force sdk | Out-Null
  $zip = "sdk/webview2.$version.zip"
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $zip -UseBasicParsing
  $got = (Get-FileHash $zip -Algorithm SHA256).Hash
  if ($got -ne $hash) { Remove-Item $zip; throw "The WebView2 SDK is not the pinned one: SHA-256 $got" }
  Expand-Archive $zip "sdk/$version" -Force
  Remove-Item $zip
}

$where = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vs = & $where -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw 'Visual Studio with C++ was not found.' }
$variables = & cmd /d /c "`"$vs\VC\Auxiliary\Build\vcvars64.bat`" >nul && set"
foreach ($line in $variables) { $name, $value = $line -split '=', 2; if ($value) { Set-Item "env:$name" $value } }

New-Item -ItemType Directory -Force $Out | Out-Null
$sdk = "sdk/$version/build/native"
$sources = (Get-ChildItem src/*.cpp).FullName | Resolve-Path -Relative
$libraries = "$sdk/x64/WebView2LoaderStatic.lib", 'user32.lib', 'gdi32.lib', 'shell32.lib', 'ole32.lib', 'oleaut32.lib', 'advapi32.lib', 'urlmon.lib', 'propsys.lib', 'bcrypt.lib', 'comctl32.lib', 'version.lib', 'uuid.lib'
# /Brepro: the same sources and tools give the same bytes.
# A download lies among other files, and no DLL may come from there. /DEPENDENTLOADFLAG sees to what this exe names, but not to
# what those DLLs need in turn: the ones with such needs are loaded late, when main has limited the search to System32.
$compile = '/nologo', '/std:c++20', '/utf-8', '/W4', '/WX', '/EHsc', '/O1', '/GL', '/Gy', '/MT', '/guard:cf', '/Brepro', '/DUNICODE', '/D_UNICODE', '/DNDEBUG', '/DNOMINMAX', "/I$sdk/include"
$link = '/LTCG', '/OPT:REF', '/OPT:ICF', '/Brepro', '/GUARD:CF', '/CETCOMPAT', '/DEPENDENTLOADFLAG:0x800', '/INCREMENTAL:NO', '/DELAYLOAD:urlmon.dll', '/DELAYLOAD:propsys.dll', '/DELAYLOAD:bcrypt.dll', '/DELAYLOAD:comctl32.dll', '/IGNORE:4199', 'delayimp.lib'
$windowed = '/SUBSYSTEM:WINDOWS', '/MANIFEST:EMBED', '/MANIFESTINPUT:pi-app.manifest', '/MANIFESTUAC:NO'

function Invoke-Build([string]$name, [string[]]$files, [string[]]$more, [string[]]$linkMore) {
  New-Item -ItemType Directory -Force "$Out/$name.obj" | Out-Null
  & cl @compile @more "/Fo$Out/$name.obj/" @files /link @link @linkMore "/OUT:$Out/$name.exe" @libraries
  if ($LASTEXITCODE) { throw "$name did not build" }
}

& rc /nologo /fo "$Out/pi-app.res" pi-app.rc
if ($LASTEXITCODE) { throw 'pi-app.rc did not build' }
Invoke-Build 'pi-app' ($sources + "$Out/pi-app.res") @() $windowed
if ($Test) {
  # The same program, but what it would open in the person's browser goes to a file (test/log-open.h).
  Invoke-Build 'pi-app-log' ($sources + "$Out/pi-app.res") @("/FI$PSScriptRoot/test/log-open.h", '/D_CRT_SECURE_NO_WARNINGS') $windowed
  Invoke-Build 'unit' (@($sources | Where-Object { $_ -notmatch 'main\.cpp$' }) + 'test/unit.cpp') @('/Isrc') @('/SUBSYSTEM:CONSOLE')
  Invoke-Build 'probe' @('test/probe.cpp') @('/D_CRT_SECURE_NO_WARNINGS') @('/SUBSYSTEM:CONSOLE', '/MANIFEST:EMBED')
}
$exe = Get-Item "$Out/pi-app.exe"
"$($exe.Length) bytes  $((Get-FileHash $exe -Algorithm SHA256).Hash.ToLower())"
} finally {
  Pop-Location
}
