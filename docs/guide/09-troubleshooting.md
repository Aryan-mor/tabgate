# Troubleshooting

Start with `tabgate status` or the control page. Run `tabgate serve` in a terminal to see why a start
fails.

## Ports

| Port  | Used for                      | Other port for tries     |
| ----- | ----------------------------- | ------------------------ |
| 47650 | The extension                 | `TABGATE_EXTENSION_PORT` |
| 47652 | The API of your programs      | `TABGATE_API_PORT`       |
| 47653 | The control page and commands | `TABGATE_CONTROL_PORT`   |

"Port … is taken": another tabgate runs, or another program uses the port. An older StoryPilot with
its built-in extension uses port 47650: close it and turn its extension off. The extension only looks
for port 47650, so change the extension port only for tries without it.

## tabgate does not start

- "The keychain of this computer cannot be used": set up your system's secret store. On Linux you
  need a secret service.
- "tabgate did not start": run `tabgate serve` to read the reason.

## The control page is empty

It only works when tabgate opened it. Use `tabgate open` or the Start menu entry. A restart of
tabgate ends old pages.

## A program cannot connect

- "Too many connection requests failed": open the control page yourself (`tabgate open`).
- No page appeared: open it with `tabgate open`, or answer with `tabgate allow <code>`.

## Pairing

- The code works for 5 minutes and 5 tries. Get a new one.
- After you moved from another program, or after `tabgate unpair`, pair again. The popup shows the
  form by itself.

## Chrome closed (`extension_offline`)

Open Chrome and check that the extension is on in `chrome://extensions`. After an update of tabgate,
reload the extension there.

## A warning (`site_warning`)

Open the site in Chrome, read what Google says, and only then click **Unlock** on tabgate's control
page. Nothing else can lift it: not a command, not a program, not a key. Lifting it does not change
what Google thinks of your account, so slow down. If the saved file of warnings cannot be read,
tabgate locks both sites until you lift them.

## Google changed a page (`page_failed`)

Check that Gemini and Flow are in English and that you are signed in. Then look for a newer tabgate
(`tabgate update check`).

## A request seems lost

Do not send it again. Look in Gemini or Flow first. With a request id you can ask what happened
([long requests](06-long-requests.md)).

## Node programs time out after 5 minutes

Node's `fetch` waits 5 minutes for headers. Stream chat answers and use long requests for pictures.

## Accounts

"The list of Google accounts cannot be read": save it again with `tabgate accounts <emails>`.

`accounts_used_up`: Flow said that each account reached its usage limit. The message, `tabgate
accounts` and the control page say until when tabgate leaves them alone
([why](07-optional-features.md#the-usage-limit-of-an-account)). Wait, or add an account.
