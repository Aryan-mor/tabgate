# Pictures

`flow-image` makes one picture per request in Flow. The answer is always `b64_json`, with
`output_format` (`png`, `jpeg` or `webp`) and `size` as `<width>x<height>`.

- `POST /v1/images/generations` with `prompt` (up to 10,000 characters).
- `POST /v1/images/edits` with one to five reference pictures: a form with `image` or `image[]`
  files, or JSON with `images: [{ "image_url": "data:image/png;base64,…" }]`. Each picture is PNG,
  JPEG or WebP up to 30 MB. File ids and web addresses are refused: tabgate fetches nothing.

## Shape and size

Flow knows three shapes, `9:16`, `16:9` and `1:1`, and two sizes, `1k` and `2k`.

- `size` is `"<width>x<height>"` or `auto`. The nearest shape is taken. `1024x1536` gives `9:16`,
  `1536x1024` gives `16:9`. Without it you get `1:1`.
- `2k` comes when the longer side is 2048 or more, or `quality` is `hd`, `high`, `max` or `xhigh`.
  Else `1k`.

## Refused

`n` above 1, `mask`, `stream`, `response_format: "url"` and another model.

A picture can wait in Flow for a press of its button, and can take minutes. Node's `fetch` gives up
after 5 minutes without an answer, so use [long requests](06-long-requests.md) there. Pictures go
into one Flow project, or into a [named project](07-optional-features.md).

## Example: edit a picture

<!-- example: typescript/edit-picture.ts -->

```ts
/** A picture from reference pictures: `TABGATE_KEY=<your key> node edit-picture.ts photo.png`. */
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import OpenAI from "openai";

const ADDRESS = process.env.TABGATE_URL ?? "http://127.0.0.1:47652";
const apiKey = process.env.TABGATE_KEY;
const reference = process.argv[2];
if (!apiKey || !reference) {
  throw new Error("Set TABGATE_KEY and give the path of a picture.");
}
const client = new OpenAI({
  apiKey,
  baseURL: `${ADDRESS}/v1`,
  maxRetries: 0,
  timeout: 30 * 60 * 1000,
});

const edited = await client.images.edit({
  image: createReadStream(reference),
  model: "flow-image",
  prompt: "The same scene at night",
  size: "1536x1024",
});
const base64 = edited.data?.[0]?.b64_json;
if (!base64) {
  throw new Error("The answer has no picture.");
}
const file = `edited.${edited.output_format ?? "png"}`;
await writeFile(file, Buffer.from(base64, "base64"));
console.info(`Saved ${file}`);
```
