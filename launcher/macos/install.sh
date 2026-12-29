#!/bin/sh
# install.sh <folder> [--open]: installs the app in <folder> for the person running this, as docs/design.md ("Mac") says.
#
# The folder holds pi-app, Info.plist, app.icns, app.json and maybe start (the secret start address), as plain files.
# The last line of the output is JSON: {"ok":true,"app":"<path>"} or {"ok":false,"error":"<why>"}. Exit 0 or 1.
#
# The bundle is made in a hidden folder beside its place and moved there whole, so a failure leaves the app of before.

# shellcheck disable=SC2015 # `fail` never returns, so `a && b || fail` is one step that failed
set -u
PATH=/usr/bin:/bin:/usr/sbin:/sbin
# Names are bytes to this script: no tool may stumble over one that is odd in the person's language.
LC_ALL=C
export PATH LC_ALL
umask 077

work=''
lock=''
closed=''

json() { printf '%s' "$1" | tr '\001-\037\177' ' ' | sed 's/[\\"]/\\&/g'; }

leave() {
	# The app that was closed for this comes back, the old one if nothing was installed.
	if [ -n "$closed" ] && [ -e "$closed" ]; then open "$closed" >&2; fi
	if [ -n "$work" ]; then rm -rf "$work"; fi
	if [ -n "$lock" ]; then rm -f "$lock"; fi
}
trap leave EXIT
trap 'exit 1' HUP INT TERM

fail() {
	printf '{"ok":false,"error":"%s"}\n' "$(json "$1")"
	exit 1
}

# Whose bundle $1 is.
owner() { plutil -extract CFBundleIdentifier raw -o - "$1/Contents/Info.plist" 2>/dev/null; }

# Where the app was when it last started (the launcher's Removing.swift writes it): the person may have moved it.
moved() { sed -n '3,$p' "$mine/place" 2>/dev/null; }

# The processes of the running app: a running app holds its lock file open.
running() { lsof -t -- "$mine/lock" 2>/dev/null; }

quit() {
	tries=0
	while pids=$(running) && [ -n "$pids" ]; do
		# The app gets five seconds to close by itself.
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

folder=${1:-}
case $# in
	1) then_open='' ;;
	2) then_open=$2 ;;
	*) fail "Usage: install.sh <folder> [--open]" ;;
esac
if [ -n "$then_open" ] && [ "$then_open" != --open ]; then fail "Usage: install.sh <folder> [--open]"; fi
if [ "$(uname -s)" != Darwin ]; then fail "This app is for a Mac."; fi
if [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 14 ]; then fail "This app needs macOS 14 or later."; fi
if [ "$(id -u)" -eq 0 ]; then fail "Run this as yourself, not as root: the app is installed for one person."; fi
case ${HOME:-} in
	/*) if [ ! -d "$HOME" ]; then fail "There is no home folder."; fi ;;
	*) fail "There is no home folder." ;;
esac
case $folder in
	/*) ;;
	*) folder=./$folder ;;
esac
for file in pi-app Info.plist app.icns app.json; do
	if [ ! -f "$folder/$file" ]; then fail "The folder to install from has no $file."; fi
done

apps="$HOME/Applications/Pi Apps"
data="$HOME/Library/Application Support/Pi Apps"
# One install or uninstall at a time: two could take the same name. shlock takes over the lock of a dead process.
# An uninstall of the last app takes the folders away: each try makes them again.
mkdir -p "$apps" "$data" || fail "The folders for the app could not be made."
tries=0
until mkdir -p "$data" && shlock -f "$data/.lock" -p $$; do
	tries=$((tries + 1))
	if [ "$tries" -ge 600 ]; then fail "Another install is still running."; fi
	sleep 0.1
done
lock=$data/.lock
mkdir -p "$apps" || fail "The folders for the app could not be made."

# What an install that was killed left.
rm -rf "$apps"/.new-??????
work=$(mktemp -d "$apps/.new-XXXXXX") || fail "The folder for the app can't be written to."

# Copied with cat: a copy without the attributes of the original, a download's quarantine among them, which codesign
# or Gatekeeper would refuse.
new=$work/new.app
mkdir -p "$new/Contents/MacOS" "$new/Contents/Resources" &&
	cat "$folder/pi-app" >"$new/Contents/MacOS/pi-app" &&
	cat "$folder/Info.plist" >"$new/Contents/Info.plist" &&
	cat "$folder/app.icns" >"$new/Contents/Resources/app.icns" &&
	cat "$folder/app.json" >"$new/Contents/Resources/app.json" &&
	chmod 755 "$new/Contents/MacOS/pi-app" || fail "The app could not be written."

# The rules are the launcher's (AppFile.swift): it says the app's id and the name of its bundle, or what is wrong.
names=$("$new/Contents/MacOS/pi-app" --check "$folder" 2>"$work/why")
case $? in
	0) ;;
	1) fail "$(cat "$work/why")" ;;
	*) fail "The launcher does not run on this Mac." ;;
esac
id=$(printf '%s\n' "$names" | sed -n 1p)
name=$(printf '%s\n' "$names" | sed -n 2p)
bundle=io.github.badlogic.pi-apps.$id
mine=$data/$id

codesign --force --sign - "$new" >&2 && codesign --verify --strict "$new" >&2 || fail "The app could not be signed."

# The start address, unless it is the one that worked already (the app keeps its SHA-256).
start=''
if [ -f "$folder/start" ]; then
	tr -d ' \t\r\n' <"$folder/start" >"$work/start" || fail "The start address could not be written."
	if [ "$(shasum -a 256 <"$work/start" | cut -c 1-64)" != "$(cat "$mine/used" 2>/dev/null)" ]; then
		start=$work/start
	fi
fi

# Its name, or with a number when another bundle has it.
target=$apps/$name.app
number=1
while [ -e "$target" ] || [ -L "$target" ]; do
	if [ "$(owner "$target")" = "$bundle" ]; then break; fi
	number=$((number + 1))
	target="$apps/$name ($number).app"
done

if [ -n "$start" ] || ! diff -r "$target" "$new" >/dev/null 2>&1; then
	if [ -n "$(running)" ]; then
		for old in "$apps"/*.app "$(moved)"; do
			if [ "$(owner "$old")" = "$bundle" ]; then closed=$old; fi
		done
		quit || fail "The running app could not be closed."
	fi
	if [ -n "$start" ]; then
		mkdir -p "$mine" && chmod 700 "$mine" && mv -f "$start" "$mine/start" ||
			fail "The start address could not be written."
	fi
	if [ -e "$target" ]; then
		mv "$target" "$work/old.app" || {
			if [ -n "$start" ]; then rm -f "$mine/start"; fi
			fail "The app of before could not be replaced."
		}
	fi
	mv "$new" "$target" || {
		if [ -e "$work/old.app" ]; then mv "$work/old.app" "$target"; fi
		if [ -n "$start" ]; then rm -f "$mine/start"; fi
		fail "The app could not be moved to its place."
	}
	if [ -n "$closed" ]; then closed=$target; fi
fi
rm -f "$folder/start"

# The same app under the name it had, or where the person put it.
count=0
register=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
for old in "$apps"/*.app "$(moved)"; do
	# shellcheck disable=SC3013 # macOS has it; a comparison of the names would trip over how Unicode writes them
	if [ "$old" -ef "$target" ] || [ "$(owner "$old")" != "$bundle" ]; then continue; fi
	"$register" -u "$old" >/dev/null 2>&1
	# Away in one step: deleted in its place, an install that is killed would leave half of it there.
	count=$((count + 1))
	mv "$old" "$work/old-$count.app" || fail "The app under its old name could not be removed."
done
# So that Spotlight and Launchpad know it at once.
"$register" -f "$target" >/dev/null 2>&1

# It notes where it is, and clears what is left of apps that went to the Trash and out of it. That takes the lock.
rm -f "$lock"
lock=''
CFFIXED_USER_HOME=$HOME "$target/Contents/MacOS/pi-app" --installed >/dev/null 2>&1 </dev/null ||
	echo "What is left of removed apps could not be looked for." >&2

if [ -n "$then_open" ] || [ -n "$closed" ]; then
	closed=''
	open "$target" >&2 || echo "The app is installed, but could not be opened from here." >&2
fi
printf '{"ok":true,"app":"%s"}\n' "$(json "$target")"
