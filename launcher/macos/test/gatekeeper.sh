#!/bin/sh
# Reports what Gatekeeper says of an installed app, and what a browser's quarantine mark on a copy changes: whether a
# zip download could ever be offered for the Mac. A report, not a test: gatekeeper.sh <app>.
app=$1
copy=$(mktemp -d)/Quarantined.app
set -x
sw_vers -productVersion
csrutil status
spctl --status
codesign -dvv "$app"
codesign --verify --strict --verbose=2 "$app"
spctl --assess --type execute -vv "$app"
cp -R "$app" "$copy"
xattr -r -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;$(uuidgen)" "$copy"
xattr -l "$copy"
spctl --assess --type execute -vv "$copy"
open "$copy"
set +x
seconds=0
while [ $seconds -lt 12 ] && ! pgrep -fl Quarantined.app; do
	sleep 1
	seconds=$((seconds + 1))
done
echo "running after $seconds s: $(pgrep -fl Quarantined.app || echo no)"
if [ -n "${SHOTS:-}" ]; then screencapture -x "$SHOTS/99-quarantined.png"; fi
osascript -e 'tell application "System Events" to get value of static texts of windows of (every process whose name is "CoreServicesUIAgent")' 2>&1
log show --last 1m --style compact --predicate 'process == "syspolicyd" OR process == "CoreServicesUIAgent"' 2>/dev/null | grep -i -e gatekeeper -e GK -e quarantin | cut -c 1-300 | tail -n 20
pkill -f Quarantined.app
exit 0
