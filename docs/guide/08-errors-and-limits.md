# Errors and limits

An error has the shape of the OpenAI API:

```json
{ "error": { "code": "line_full", "message": "…", "param": null, "type": "invalid_request_error" } }
```

`type` is `server_error` for status 500 and above, else `invalid_request_error`.

## Retry rules

- **Never repeat a request that may have reached Google.** Set your library's retries to 0, because
  libraries also retry after a lost connection.
- Only the codes marked "yes" below happen before anything was sent. Every other answer carries the
  header `x-should-retry: false`.
- A lost connection tells you nothing about what was sent. Use a
  [request id](06-long-requests.md) and ask.

## Codes

| Code                       | HTTP | Retry | Meaning                                                                    |
| -------------------------- | ---- | ----- | -------------------------------------------------------------------------- |
| `account_not_allowed`      | 403  | no    | None of the requested accounts is allowed                                  |
| `accounts_used_up`         | 403  | no    | Every account reached its usage limit of Flow. Nothing was charged         |
| `app_not_found`            | 404  | no    | The connection was removed                                                 |
| `connect_busy`             | 409  | no    | Another connection request is open, or too many failed                     |
| `connect_denied`           | 403  | no    | The person said no                                                         |
| `connect_expired`          | 410  | no    | The connection request ran out or was used                                 |
| `context_length_exceeded`  | 400  | no    | The message is too long for Gemini                                         |
| `conversation_busy`        | 409  | yes   | An earlier message of this chat is still being answered                    |
| `conversation_moved_on`    | 400  | no    | The chat went on after that response                                       |
| `conversation_not_found`   | 404  | no    | Unknown conversation or response, or the chat is gone in Gemini            |
| `credits_not_allowed`      | 403  | no    | A video was asked for without `allow_credits`. Nothing was sent            |
| `extension_offline`        | 503  | yes   | Chrome or the extension is not connected                                   |
| `flow_failed`              | 422  | no    | Flow could not make the video. The message is what Flow said               |
| `flow_minors_refusal`      | 422  | no    | Flow refused a picture of a minor (even after retrying without people)     |
| `flow_policy`              | 422  | no    | Flow refused the prompt or a frame by its rules                            |
| `flow_quota`               | 422  | no    | No credits or quota left in Flow                                           |
| `flow_timeout`             | 422  | no    | No video came in time. It may still be made in Flow                        |
| `forbidden`                | 403  | no    | Wrong `Host`, a website, or a wrong verifier                               |
| `invalid_api_key`          | 401  | no    | The key is missing or wrong                                                |
| `invalid_request`          | 400  | no    | The request does not fit, or is too large                                  |
| `line_full`                | 429  | yes   | Too many requests are waiting                                              |
| `model_not_found`          | 404  | no    | Another model than `gemini-web`, `flow-image` or `flow-video`              |
| `not_found`                | 404  | no    | No such address, project or connection request                             |
| `page_failed`              | 422  | no    | The job failed on the page, or Chrome was lost. It may have been sent      |
| `permission_missing`       | 403  | no    | Removing the built-in `setup` key, which is not a connection               |
| `request_already_finished` | 409  | no    | The request already finished, so no manual answer can be submitted         |
| `request_id_used`          | 409  | no    | This request id was used for other content                                 |
| `request_not_finished`     | 409  | no    | There is no result yet                                                     |
| `request_not_found`        | 404  | no    | Unknown, expired or lost in a restart                                      |
| `request_stopped`          | 422  | no    | The request was stopped or cancelled, or the API closed                    |
| `server_error`             | 500  | no    | Something else failed                                                      |
| `site_warning`             | 403  | no    | Google warned. A person must lift it on tabgate's control page             |
| `unsupported_parameter`    | 400  | no    | Asks for something tabgate cannot do                                       |
| `video_limit`              | 403  | no    | The videos of this run are used up. Nothing was sent                       |
| `warning_changed`          | 409  | no    | Only on tabgate's own page: a newer warning replaced the one that was seen |

## Limits

| What                                           | Limit                      |
| ---------------------------------------------- | -------------------------- |
| Picture prompt                                 | 10,000 characters          |
| Message to Gemini, with history and labels     | 31,000 characters          |
| Answer of Gemini                               | 200,000 characters         |
| Reference pictures                             | 5, each up to 30 MB        |
| Start and end frame of a video                 | each up to 30 MB           |
| Videos per run of tabgate                      | 10, or what the person set |
| One video, from its turn                       | given up after 20 minutes  |
| Video file                                     | 100 MB                     |
| Reference description                          | 500 characters             |
| Accounts in the list or header                 | 5                          |
| An account after its usage limit of Flow       | left alone for 24 hours    |
| Body of chat, responses and conversations      | 4 MB                       |
| Body of connect, redeem, prove and project     | 4 KB                       |
| Requests that wait in line                     | 20                         |
| Remembered conversations                       | 1,000                      |
| Results of requests with an id                 | 10, for 30 minutes         |
| Unasked request that was not sent              | cancelled after 2 minutes  |
| `wait` when you poll                           | 25 seconds                 |
| Connection request                             | 2 minutes, one at a time   |
| Failed connection requests before new are shut | 3 within 10 minutes        |
| Name of a program                              | 40 characters              |
| Name of a project                              | 100 characters             |
| Pairing code                                   | 5 minutes, 5 wrong tries   |
