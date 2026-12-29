#!/bin/sh
# uninstall.sh <id> [--known | --left]: closes the app with this id and removes it with everything it saved on this Mac.
#
#   --known  the Pi knows already; without it the app tells the Pi first, which ends its sign-in ("told" in the answer)
#   --left   only what is left of an app that is gone: does nothing while its bundle is there or it runs
#
# Runs from a temporary copy, never from the app's bundle, which goes. "Remove This App" in the app's menu runs it too:
# build.sh puts it into the launcher. The last line of the output is JSON: {"ok":true,"app":"<path it had>","told":true},
# app null when it was not there, told missing with an option, or {"ok":false,"error":"<why>"}. Exit 0 or 1.

set -u
PATH=/usr/bin:/bin:/usr/sbin:/sbin
LC_ALL=C
export PATH LC_ALL
umask 077

work=''
lock=''

json() { printf '%s' "$1" | tr '\001-\037\177' ' ' | sed 's/[\\"]/\\&/g'; }

leave() {
	if [ -n "$work" ]; then rm -rf "$work"; fi
	# Folders the last app leaves empty; the first while no install can be making its app there.
	if [ -n "$lock" ]; then
		rmdir "$apps" 2>/dev/null
		rm -f "$lock"
		rmdir "$data" 2>/dev/null
	fi
}
trap leave EXIT
trap 'exit 1' HUP INT TERM

fail() {
	printf '{"ok":false,"error":"%s"}\n' "$(json "$1")"
	exit 1
}

owner() { plutil -extract CFBundleIdentifier raw -o - "$1/Contents/Info.plist" 2>/dev/null; }

# Where the app was when it last started (the launcher's Removing.swift writes it): the person may have moved it.
moved() { sed -n '3,$p' "$mine/place" 2>/dev/null; }

running() { lsof -t -- "$mine/lock" 2>/dev/null; }

quit() {
	tries=0
	while pids=$(running) && [ -n "$pids" ]; do
		signal=TERM
		if [ "$tries" -ge 50 ]; then signal=KILL; fi
		if [ "$tries" -ge 100 ]; then return 1; fi
		if [ "$tries" -eq 0 ] || [ "$signal" = KILL ]; then
			# shellcheck disable=SC2086 # one word for each process
			kill -s "$signal" $pids 2>/dev/null
		fi
		tries=$((tries + 1))
		sleep 0.1
	done
}

id=${1:-}
# It names folders to delete, so nothing but an id gets past here.
case $id in
	'' | *[!a-z0-9]*) fail "That is not an app's id." ;;
esac
option=${2:-}
case $#$option in
	1 | 2--known | 2--left) ;;
	*) fail "Usage: uninstall.sh <id> [--known | --left]" ;;
esac
if [ ${#id} -lt 10 ] || [ ${#id} -gt 32 ]; then fail "That is not an app's id."; fi
if [ "$(uname -s)" != Darwin ]; then fail "This is for a Mac."; fi
if [ "$(id -u)" -eq 0 ]; then fail "Run this as the person the app is installed for, not as root."; fi
case ${HOME:-} in
	/*) if [ ! -d "$HOME" ]; then fail "There is no home folder."; fi ;;
	*) fail "There is no home folder." ;;
esac

apps="$HOME/Applications/Pi Apps"
data="$HOME/Library/Application Support/Pi Apps"
bundle=io.github.badlogic.pi-apps.$id
mine=$data/$id

mkdir -p "$data" || fail "The folder of the apps can't be written to."
tries=0
until mkdir -p "$data" && shlock -f "$data/.lock" -p $$; do
	tries=$((tries + 1))
	if [ "$tries" -ge 600 ]; then fail "An install is still running."; fi
	sleep 0.1
done
lock=$data/.lock

told=''
found=''
for old in "$apps"/*.app "$(moved)"; do
	if [ "$(owner "$old")" = "$bundle" ]; then
		found=$old
		break
	fi
done
if [ "$option" = --left ] && { [ -n "$found" ] || [ -n "$(running)" ]; }; then
	printf '{"ok":true,"app":null}\n'
	exit 0
fi
if [ -z "$option" ]; then
	told=false
	if [ -n "$found" ]; then
		# The app writes its sign-in to the disk as it quits, and its program reads it there.
		quit || fail "The running app could not be closed."
		CFFIXED_USER_HOME=$HOME "$found/Contents/MacOS/pi-app" --tell-removed >/dev/null 2>&1 </dev/null &
		child=$!
		tries=0
		# It gives up after five seconds by itself.
		while kill -0 $child 2>/dev/null; do
			tries=$((tries + 1))
			if [ "$tries" -eq 80 ]; then kill -s KILL $child 2>/dev/null; fi
			sleep 0.1
		done
		if wait $child 2>/dev/null; then told=true; fi
	fi
fi

# Out of its place first, so that nobody starts it again meanwhile.
register=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
app=''
count=0
for old in "$apps"/*.app "$(moved)"; do
	if [ "$(owner "$old")" != "$bundle" ]; then continue; fi
	if [ -z "$work" ]; then
		mkdir -p "$apps"
		work=$(mktemp -d "$apps/.new-XXXXXX") || fail "The app's folder can't be written to."
		# What macOS remembers of its use of the microphone and the camera.
		tccutil reset All "$bundle" >/dev/null 2>&1
	fi
	count=$((count + 1))
	mv "$old" "$work/$count.app" || fail "The app could not be removed."
	"$register" -u "$old" >/dev/null 2>&1
	if [ -z "$app" ]; then app=$old; fi
done

quit || fail "The running app could not be closed."

# WebKit's own processes end a moment after the app and may still write: until nothing comes back.
defaults delete "$bundle" >/dev/null 2>&1
library=$HOME/Library
tries=0
while :; do
	left=''
	for path in "$mine" "$library/WebKit/$bundle" "$library/Caches/$bundle" "$library/HTTPStorages/$bundle" \
		"$library/HTTPStorages/$bundle.binarycookies" "$library/Cookies/$bundle.binarycookies" \
		"$library/Preferences/$bundle.plist" "$library/Saved Application State/$bundle.savedState" \
		"$(getconf DARWIN_USER_CACHE_DIR)"*"$bundle" "$(getconf DARWIN_USER_TEMP_DIR)"*"$bundle"; do
		if [ -e "$path" ]; then
			left=1
			rm -rf "$path"
		fi
	done
	if [ -z "$left" ] && [ "$tries" -gt 0 ]; then break; fi
	tries=$((tries + 1))
	if [ "$tries" -ge 50 ]; then fail "The app is gone, but not all it saved could be removed."; fi
	sleep 0.2
done

if [ -n "$app" ]; then app="\"$(json "$app")\""; else app=null; fi
printf '{"ok":true,"app":%s%s}\n' "$app" "${told:+,\"told\":$told}"
