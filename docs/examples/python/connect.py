"""Gets a key that the person allows with one click on tabgate's page. Only the standard library."""

import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.error
import urllib.request

ADDRESS = os.environ.get("TABGATE_URL", "http://127.0.0.1:47652")
# No proxy: the address is on this computer.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def call(path, body=None, key=None):
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(ADDRESS + path, data=data, headers=headers)
    try:
        with OPENER.open(request, timeout=30) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        problem = json.load(error)["error"]
        raise SystemExit(f"{problem['code']}: {problem['message']}")


# Is tabgate there? No key is needed, and none is sent.
_, hello = call("/tabgate/v1/hello")
assert hello["object"] == "tabgate.hello"

# Ask. Only the holder of the verifier can collect the key.
verifier = secrets.token_hex(32)
challenge = hashlib.sha256(verifier.encode()).hexdigest()
_, opened = call("/tabgate/v1/connect", {"name": "Python example", "challenge": challenge})
print(f"Code {opened['code']}. Click Allow on the tabgate page that opened.", flush=True)

status = 202
while status == 202:
    time.sleep(1)
    status, connected = call(f"/tabgate/v1/connect/{opened['id']}/redeem", {"verifier": verifier})
key, app_id = connected["key"], connected["app_id"]

# Check that the server knows the key, before the key is ever sent to it.
nonce = secrets.token_hex(32)
_, proved = call("/tabgate/v1/prove", {"app_id": app_id, "nonce": nonce})
expected = hmac.new(key.encode(), f"tabgate-server\n{nonce}".encode(), hashlib.sha256)
if not hmac.compare_digest(proved["proof"], expected.hexdigest()):
    raise SystemExit("This is not your tabgate. The key was not sent.")

_, state = call("/tabgate/v1/status", key=key)
# Keep the key in the secret store of your system. Do not print or log it.
print(f"Connected as app {app_id}. Chrome: {state['chrome']}.")
