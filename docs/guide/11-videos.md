# Videos

`flow-video` makes one video per request in Google Flow: frames to video with Veo 3.1 Lite, 9:16,
8 seconds, from a start frame, an optional end frame and a prompt. **Every video costs credits of
your Flow plan.**

## Ask for a video

`POST /v1/videos/generations` with the start frame as `image`, the end frame as `end_image`, the
`prompt`, and `allow_credits=true`. See the [reference](10-reference.md).

- `X-Tabgate-Request-Id` is required. Save the id before you send.
- A video takes minutes. Use `Prefer: respond-async` and follow the
  [request](06-long-requests.md): `step` is `in_line`, `opening`, `preparing`, `waiting_for_press`,
  `making` or `saving`, and `sent: true` means the button may have been pressed and credits may be
  spent; a lost connection to Chrome counts as that.
- The answer names a file on this computer. tabgate keeps it in the `videos` folder of its data.

## Credits

- Without `allow_credits=true` nothing is sent.
- One run of tabgate makes at most 10 videos. Only a person changes that, in a terminal:
  `tabgate videos limit 20`. A video counts from the moment its button is pressed.
- tabgate presses the button at most once per account and never tries a failed video again. If it
  cannot see that Flow started, it asks the person to look and press (`waiting_for_press`).
- One exception: Flow says that the account reached its usage limit and that you have not been
  charged. With a list of [accounts](07-optional-features.md#the-usage-limit-of-an-account), tabgate
  then asks the next one, and the video still counts once. Not after `waiting_for_press`.
- The same request id is never sent twice, also after a restart. `GET /tabgate/v1/videos/{id}` tells
  what became of it.

## Chrome in the background

While a picture or a video is made, Chrome shows that tabgate is debugging the browser. This lets the
Flow tab work while it is hidden or minimized. Leave that bar alone: **Cancel** turns this off for the
job, and a hidden tab may then fail.

## When it fails

The error message is what Flow said, for example about its rules (`flow_policy`) or missing credits
(`flow_quota`). `accounts_used_up` means that no account had usage left and nothing was charged, so
the same request id can be used again later. `flow_timeout` and `page_failed` after `sent: true` mean that the video may still be
in Flow: look there before you ask again. To make it again, and pay again, use a new request id.
