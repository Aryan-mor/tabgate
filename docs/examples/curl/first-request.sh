#!/usr/bin/env bash
# One chat message and one picture. Run: TABGATE_KEY=<your key> bash first-request.sh
set -euo pipefail
url="${TABGATE_URL:-http://127.0.0.1:47652}"
auth="Authorization: Bearer ${TABGATE_KEY:?Set TABGATE_KEY to the key of your program}"

# No --retry: a request can have reached Google.
curl --silent --show-error --fail-with-body --max-time 1800 "$url/v1/chat/completions" \
  -H "$auth" -H "Content-Type: application/json" \
  -d '{"model":"gemini-web","messages":[{"role":"user","content":"Write a haiku about rain. Answer in one code block."}]}'
echo

curl --silent --show-error --fail-with-body --max-time 1800 "$url/v1/images/generations" \
  -H "$auth" -H "Content-Type: application/json" -o picture.json \
  -d '{"model":"flow-image","prompt":"A red boat on calm water","size":"1024x1536"}'
sed -n 's/.*"b64_json":"\([^"]*\)".*/\1/p' picture.json | base64 -d >picture.png
echo "Saved picture.png"
