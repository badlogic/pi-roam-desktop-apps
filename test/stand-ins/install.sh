#!/bin/sh
# Stands in for the Mac's install.sh: keeps what it was given in a folder that plays the Mac (PI_APPS_HOME).
set -eu
home=${PI_APPS_HOME:?}
printf '%s\n' "$*" >> "$home/commands.log"
ls -ld "$1" | cut -c 1-10 >> "$home/modes.log"
if [ "$(cat "$home/behaves" 2>/dev/null)" = refuses ]; then
	echo '{"ok":false,"error":"There is no room left."}'
	exit 1
fi
id=$(sed -n 's/.*"id":"\([a-z0-9]*\)".*/\1/p' "$1/app.json")
mkdir -p "$home/Pi Apps/$id"
for file in pi-app Info.plist app.icns app.json start; do cp "$1/$file" "$home/Pi Apps/$id/$file"; done
echo 'some other line'
echo "{\"ok\":true,\"app\":\"$home/Applications/Pi Apps/x.app\"}"
