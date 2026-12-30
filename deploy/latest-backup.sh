#!/bin/bash
# Prints the newest nightly database dump. The Proxmox host at home fetches it
# over SSH every night with a key that can run only this script, and stores an
# encrypted copy in Google Drive.
set -euo pipefail

latest=$(find /var/backups/wohnly -maxdepth 1 -name 'nightly-*.dump' -mmin -1560 | sort | tail -1)
if [ -z "$latest" ]; then
  echo "No nightly Wohnly backup from the last 26 hours" >&2
  exit 1
fi
cat "$latest"
