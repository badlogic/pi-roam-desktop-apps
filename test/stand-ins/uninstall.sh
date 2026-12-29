#!/bin/sh
# Stands in for the Mac's uninstall.sh.
set -eu
printf 'uninstall %s\n' "$*" >> "${PI_APPS_HOME:?}/commands.log"
rm -rf "$PI_APPS_HOME/Pi Apps/$1"
[ "${2-}" = --known ] && told='' || told=',"told":false'
echo "{\"ok\":true,\"app\":null$told}"
