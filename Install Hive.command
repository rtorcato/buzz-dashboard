#!/bin/sh
# macOS: double-click to start Hive and open its setup page.
# It runs scripts/install.sh; see that file for what it does.
cd "$(dirname "$0")" || exit 1
./scripts/install.sh
status=$?
printf '\nYou can close this window.\n'
exit "$status"
