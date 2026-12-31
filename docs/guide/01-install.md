# Install and start

tabgate is a small program on your computer. It serves an OpenAI-style API to your programs, and a
Chrome extension does the work by hand in your own Gemini and Flow tabs.

## Read this first

- tabgate works in your own Google account. **Google may restrict an account that uses automation.**
  The extension presses a button that Flow wants a person to press. tabgate is not affiliated with
  Google, and the pages can change at any time.
- **One job runs at a time.** Other requests wait in a line.
- **A program must not repeat a request that may have been sent.**
- **JSON schemas and tools are not supported.**

## What you need

- Chrome, signed in to Gemini and Flow, with both pages in English.
- A safe place for secrets: the Windows Credential Manager, the macOS Keychain or a Linux secret
  service such as GNOME Keyring. Without one tabgate does not start. So far it was only tried on
  Windows.
- To run from source: Node 24 or later and pnpm.

## Install on Windows

When a release is published on [GitHub](https://github.com/Aryan-mor/tabgate/releases/latest):

1. Download `tabgate-Setup-<version>.exe` and run it. It needs no administrator rights and installs
   to `%LOCALAPPDATA%\Programs\tabgate`. The installer is not code signed, so Windows may warn you.
2. It adds a Start menu entry **tabgate**, which starts the program and opens its control page, and
   the address `tabgate://` so that other programs can open it.

The same files come as `tabgate-<version>-win-x64.zip`, which you unpack and run without installing.

The installer adds its folder to your user's `PATH`, so `tabgate <command>` works in a terminal that
you open afterwards. Uninstalling removes the entry again. With the zip, type `.\tabgate.cmd
<command>` in its folder, or run `.\tabgate.cmd path add` there once.

## Run from source (Windows, macOS, Linux)

```sh
pnpm install
pnpm build
node apps/bridge/dist/tabgate.js
```

Here `tabgate <command>` means `node apps/bridge/dist/tabgate.js <command>`. A source copy does not
register `tabgate://`.

## The control page

`tabgate open` starts tabgate if needed and opens the control page. The Start menu entry does the
same. The page has five parts: **Programs**, **Status**, **Chrome**, **Google** and **Settings**.
It only works when tabgate opened it: the address `http://127.0.0.1:47653` alone shows only how to
open it.

## Add the extension and pair it

1. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and pick `%LOCALAPPDATA%\Programs\tabgate\extension` (installed) or
   `apps/extension/dist` (source). The control page shows the folder.
3. On the control page, under **Chrome**, press **Get a pairing code**. Or run `tabgate pair`.
4. Click the extension's icon and type the six digits. The code works for 5 minutes and stops
   working after 5 wrong tries.

The extension connects to one program at a time, on port 47650.

## Coming from StoryPilot

Close StoryPilot 0.1.13 or older, because it uses the same port for the extension. At its first
start tabgate takes over the warnings that StoryPilot had saved. A site with a warning stays paused
until you click **Unlock** on tabgate's control page. StoryPilot's file is not changed.

## Start when you sign in

Off by default. Turn it on under **Settings** on the control page, or:

```sh
tabgate autostart on
tabgate autostart status
tabgate autostart off
```

It works on Windows only. It adds the value `tabgate` to your user's `Run` key and does not open the
control page.

## Commands

| Command                       | What it does                                            |
| ----------------------------- | ------------------------------------------------------- |
| `tabgate`, `tabgate serve`    | Runs in this terminal                                   |
| `tabgate start`               | Starts in the background                                |
| `tabgate stop`                | Ends the program                                        |
| `tabgate status [--json]`     | State, connected programs, warnings                     |
| `tabgate open`                | Starts if needed and opens the control page             |
| `tabgate pair`, `unpair`      | Pairs the extension, or forgets it                      |
| `tabgate apps [remove <id>]`  | Lists connected programs, or removes one                |
| `tabgate allow <code>`        | Allows a program that asks to connect. Needs a terminal |
| `tabgate deny <code>`         | Refuses it                                              |
| `tabgate accounts [emails]`   | Google accounts to use. `accounts all` allows every one |
| `tabgate recipes [clear]`     | Shows how many learned clicks are saved, or clears them |
| `tabgate unlock flow\|gemini` | Opens the control page at a warning. It lifts nothing   |
| `tabgate key`                 | Shows the address and the key. Needs a terminal         |
| `tabgate key new`             | Makes a new key                                         |
| `tabgate autostart ...`       | `on`, `off` or `status`                                 |
| `tabgate update [check]`      | Looks for a new version and installs it                 |
| `tabgate path add`, `remove`  | Windows: use `tabgate` by name, or no longer            |
| `tabgate version`, `help`     |                                                         |

In a running `tabgate serve` you can also type `status`, `pair`, `unpair`, `setup` (shows the key),
`new key`, `stop` (stops the current request), `open`, `allow CODE`, `deny CODE`,
`unlock flow|gemini`, `accounts [emails]`, `recipes [clear]`, `help` and `quit`.

## Update

tabgate looks for a new release on GitHub at most once a day and sends nothing about you. You can
turn this off under **Settings**. It never installs by itself. An installed copy updates with the
button on the page or with `tabgate update`, which downloads the installer, compares its SHA-256
with the release's `SHA256SUMS` and runs it only when they match. A portable or source copy is
updated by hand. When an update changes the extension, the page says to reload tabgate in
`chrome://extensions`.

## Uninstall

Run `tabgate autostart off` (source copy), then remove tabgate in Windows Settings. The uninstaller
asks whether to delete your data and keeps it by default. Remove the extension in
`chrome://extensions`. The entries of tabgate in your system's keychain stay; delete them there if
you want.

Data is in `%APPDATA%\tabgate` (Windows), `~/Library/Application Support/tabgate` (macOS) or
`~/.config/tabgate` (Linux). The text of messages is not saved.

Next: [connect a program](02-connect-an-app.md).
