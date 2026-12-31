#!/bin/bash
# steps.sh <simulator's id> <steps file> [<app's name>]: runs the steps there, pictures into scripts/iphone/build/shots
cd "$(dirname "$0")" || exit 1
mkdir -p build/shots
[ -d build/dd ] || xcodebuild build-for-testing -project Phone.xcodeproj -scheme Phone -destination "id=$1" \
	-derivedDataPath build/dd > build/build.log 2>&1 || { tail -5 build/build.log; exit 1; }
sed "s/NAME/${3:-App}/g" "$2" > build/now.txt
TEST_RUNNER_PHONE_STEPS=$PWD/build/now.txt TEST_RUNNER_PHONE_OUT=$PWD/build/shots \
	xcodebuild test-without-building -project Phone.xcodeproj -scheme Phone -destination "id=$1" \
	-derivedDataPath build/dd 2>&1 | grep -E "^(OK|MISSING|SEE)|error:|TEST "
