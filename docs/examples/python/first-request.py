"""One chat message and one picture. Run: TABGATE_KEY=<your key> python first-request.py"""

import base64
import json
import os
import urllib.error
import urllib.request

ADDRESS = os.environ.get("TABGATE_URL", "http://127.0.0.1:47652")
KEY = os.environ["TABGATE_KEY"]
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def post(path, body):
    headers = {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"}
    request = urllib.request.Request(ADDRESS + path, json.dumps(body).encode(), headers)
    # A long timeout and no repeats: a request can have reached Google.
    try:
        with OPENER.open(request, timeout=1800) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise SystemExit(error.read().decode())


message = "Write a haiku about rain. Answer in one code block."
chat = post(
    "/v1/chat/completions",
    {"model": "gemini-web", "messages": [{"role": "user", "content": message}]},
)
print(chat["choices"][0]["message"]["content"])

picture = post(
    "/v1/images/generations",
    {"model": "flow-image", "prompt": "A red boat on calm water", "size": "1024x1536"},
)
name = f"picture.{picture['output_format']}"
with open(name, "wb") as file:
    file.write(base64.b64decode(picture["data"][0]["b64_json"]))
print(f"Saved {name}")
