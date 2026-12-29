#!/bin/sh
# Builds the launcher for both processors into launcher/macos/build/pi-app, on a Mac with Xcode or its command line tools.
set -eu
cd "$(dirname "$0")"
rm -rf build
mkdir build
# "Remove This App" runs uninstall.sh, so the program carries it.
{
	printf '// Made by build.sh from uninstall.sh.\nlet uninstallScript = ###"""\n'
	cat uninstall.sh
	printf '"""###\n'
} >build/Uninstall.swift
for arch in arm64 x86_64; do
	xcrun -sdk macosx swiftc -swift-version 5 -Osize -whole-module-optimization -gnone \
		-target "$arch-apple-macos14.0" -module-name PiApp -file-prefix-map "$PWD=." \
		-Xlinker -dead_strip -o "build/$arch" src/*.swift build/Uninstall.swift
	strip -x "build/$arch"
done
lipo -create build/arm64 build/x86_64 -output build/pi-app
# lipo and strip leave signatures that no longer fit. An Apple processor runs nothing unsigned; install.sh signs again.
codesign --force --sign - --identifier pi-app build/pi-app
rm build/arm64 build/x86_64
shasum -a 256 build/pi-app
