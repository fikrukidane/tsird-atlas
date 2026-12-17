#!/bin/sh
# Run the fixed HLS monthly DEV acquisition, wait for bounded completion,
# and invoke the existing validated indicator publisher.
set -eu
case "${1:-}" in
  --host) host="${2:-}"; [ "$#" -eq 2 ] || { echo "Usage: $0 --host production-vps-host" >&2; exit 64; } ;;
  *) echo "Usage: $0 --host production-vps-host" >&2; exit 64 ;;
esac
case "$host" in ""|*[!A-Za-z0-9.-]*) echo "ERROR: production host is invalid" >&2; exit 64;; esac

runner="http://tsird-drought-runner:8090"
node /workflows/tsird-hls-ndmi-runner-client-v1.js "$runner"
exec sh /workflows/tsird-drought-automatic-indicator-publisher-v1.sh --host "$host"
