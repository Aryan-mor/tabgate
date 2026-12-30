"""A picture that you follow. Run: TABGATE_KEY=<your key> python long-request.py"""

import base64
import json
import os
import time
import urllib.error
import urllib.request
import uuid

ADDRESS = os.environ.get("TABGATE_URL", "http://127.0.0.1:47652")
KEY = os.environ["TABGATE_KEY"]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def call(path, body=None, headers=None):
    headers = {"Authorization": f"Bearer {KEY}", **(headers or {})}
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(ADDRESS + path, data=data, headers=headers)
    try:
        with OPENER.open(request, timeout=60) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        raise SystemExit(f"Look in Flow before you ask again: {error.read().decode()}")


# Make the id once and keep it. The same id never does the work twice.
request_id = str(uuid.uuid4())
status, view = call(
    "/v1/images/generations",
    {"model": "flow-image", "prompt": "A lighthouse in fog"},
    {"Prefer": "respond-async", "X-Tabgate-Request-Id": request_id},
)
assert status == 202

# Asking again is always safe. Sending the picture request again is not.
while view["status"] in ("waiting", "working"):
    print(f"{view['status']}: {view['step']}", flush=True)
    time.sleep(0.2)
    _, view = call(f"/tabgate/v1/requests/{request_id}?after={view['revision']}&wait=20")
if view["status"] != "done":
    raise SystemExit(view["error"]["message"])

_, result = call(f"/tabgate/v1/requests/{request_id}/result")
with open("long-picture.png", "wb") as file:
    file.write(base64.b64decode(result["data"][0]["b64_json"]))
print("Saved long-picture.png")
