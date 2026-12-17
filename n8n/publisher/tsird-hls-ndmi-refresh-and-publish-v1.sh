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
request_file="$(mktemp)"
status_file="$(mktemp)"
cleanup() { rm -f "$request_file" "$status_file"; }
trap cleanup EXIT INT TERM

curl -fsS -X POST "$runner/runs/hls-ndmi-monthly-full/development-test" > "$request_file"
job_id="$(node -e 'const fs=require("fs"); const x=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(!x.job_id) process.exit(2); process.stdout.write(x.job_id)' "$request_file")"

# The runner has a documented 36-hour containment limit. The runner rejects
# concurrent drought jobs, so an n8n restart cannot create a second job.
max_polls=2160
i=0
while [ "$i" -lt "$max_polls" ]; do
  curl -fsS "$runner/runs/$job_id" > "$status_file"
  state="$(node -e 'const fs=require("fs"); const x=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); process.stdout.write(String(x.status || "unknown"))' "$status_file")"
  case "$state" in
    development|degraded)
      echo "HLS acquisition completed with state: $state"
      exec sh /workflows/tsird-drought-automatic-indicator-publisher-v1.sh --host "$host"
      ;;
    failed)
      echo "HLS acquisition failed; existing public release was not changed." >&2
      exit 1
      ;;
    queued|running)
      i=$((i + 1)); sleep 60
      ;;
    *)
      echo "Unexpected HLS runner state: $state" >&2
      exit 1
      ;;
  esac
done
echo "HLS acquisition exceeded the 36-hour polling window; existing public release was not changed." >&2
exit 1
