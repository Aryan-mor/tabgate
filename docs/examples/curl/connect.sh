#!/usr/bin/env bash
# Gets a key that the person allows with one click on tabgate's page. Needs curl and openssl.
set -euo pipefail
url="${TABGATE_URL:-http://127.0.0.1:47652}"

call() {
  local answer
  answer=$(curl --silent --show-error --fail-with-body "$@") || {
    echo "$answer" >&2
    exit 1
  }
  printf '%s' "$answer"
}
field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }
sha256() { openssl dgst -sha256 "$@" | sed 's/.*[ =]//'; }

verifier=$(openssl rand -hex 32)
challenge=$(printf '%s' "$verifier" | sha256)
opened=$(call "$url/tabgate/v1/connect" -d "{\"name\":\"curl example\",\"challenge\":\"$challenge\"}")
id=$(field id <<<"$opened")
echo "Code $(field code <<<"$opened"). Click Allow on the tabgate page that opened."

key=""
while [ -z "$key" ]; do
  sleep 1
  answer=$(call "$url/tabgate/v1/connect/$id/redeem" -d "{\"verifier\":\"$verifier\"}")
  key=$(field key <<<"$answer")
done
app_id=$(field app_id <<<"$answer")

# Check that the server knows the key, before the key is ever sent to it.
nonce=$(openssl rand -hex 32)
proof=$(call "$url/tabgate/v1/prove" -d "{\"app_id\":\"$app_id\",\"nonce\":\"$nonce\"}" | field proof)
expected=$(printf 'tabgate-server\n%s' "$nonce" | sha256 -hmac "$key")
[ "$proof" = "$expected" ] || {
  echo "This is not your tabgate." >&2
  exit 1
}

# A file that only you can read. Better is the secret store of your system.
(umask 077 && printf '%s' "$key" >tabgate.key)
call "$url/tabgate/v1/status" -H "Authorization: Bearer $key" >/dev/null
echo "Connected as app $app_id. The key is in tabgate.key."
