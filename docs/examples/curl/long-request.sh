#!/usr/bin/env bash
# A picture that you follow instead of waiting. Run: TABGATE_KEY=<your key> bash long-request.sh
set -euo pipefail
url="${TABGATE_URL:-http://127.0.0.1:47652}"
auth="Authorization: Bearer ${TABGATE_KEY:?Set TABGATE_KEY to the key of your program}"
field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }

# A random UUID. Make it once and keep it: the same id never does the work twice.
hex=$(openssl rand -hex 16)
id="${hex:0:8}-${hex:8:4}-4${hex:13:3}-8${hex:17:3}-${hex:20:12}"

curl --silent --show-error --fail-with-body "$url/v1/images/generations" \
  -H "$auth" -H "Content-Type: application/json" \
  -H "Prefer: respond-async" -H "X-Tabgate-Request-Id: $id" \
  -d '{"model":"flow-image","prompt":"A lighthouse in fog"}'
echo

# Asking again is always safe. Sending the picture request again is not.
status=working
while [ "$status" = working ] || [ "$status" = waiting ]; do
  sleep 1
  view=$(curl --silent --show-error --fail-with-body "$url/tabgate/v1/requests/$id" -H "$auth")
  status=$(field status <<<"$view")
  echo "$status: $(field step <<<"$view")"
done
[ "$status" = done ] || {
  echo "$view" >&2
  exit 1
}

curl --silent --show-error --fail-with-body "$url/tabgate/v1/requests/$id/result" \
  -H "$auth" -o long-picture.json
sed -n 's/.*"b64_json":"\([^"]*\)".*/\1/p' long-picture.json | base64 -d >long-picture.png
echo "Saved long-picture.png"
