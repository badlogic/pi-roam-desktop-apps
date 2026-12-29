# Desktop apps: the design

A widget, board, document, session or any other thing or place of a Pi, installed as an app of its own: an icon on the
desktop, a window without Pi around it, its own taskbar or Dock entry. This page is what the parts agree on. A change to
"The contract" is made here first, then in every part.

## The parts

| Part | Where | What it does |
| --- | --- | --- |
| The plugin `badlogic.desktop-apps` | the repository's root | the page that shows one target alone, the Install as app sheet, the installs, the one-time sign-in, the downloads |
| The Windows launcher | `launcher/windows/` (C++, WebView2, one exe) | a window for one app; installs and removes apps |
| The Mac launcher | `launcher/macos/` (Swift, WKWebView) | the executable inside each app's bundle |
| The built launchers | `launcher/bin/pi-app.exe`, `launcher/bin/pi-app-macos` | shipped in the plugin, read with `pluginFile`; `launcher/bin/SHA256SUMS` beside them |

Nothing is downloaded at run time from anywhere but the Pi. Nothing changes in Pi Roam's base.

## Two ways to install

1. **On a computer connected to the Pi** (a machine the person has Use of at that place): the plugin's server copies the
   files over the machine's connection and runs the install there.
2. **On any other computer**, for whoever may read the target, people it is shared with included: Windows, a download, one
   `<name>.exe` made for that install; Mac, one Terminal command (`curl -fsSL '<address>' | sh`), because an app downloaded by
   a browser without an Apple Developer ID signature is refused by Gatekeeper. Neither file is signed: the sheet says what
   Windows will warn of.

## The contract

### app.json

```json
{ "v": 1, "id": "k3v9x2m4q8", "name": "Budget", "url": "https://pi.example/at/w/<ws>/t/<thing>?app=badlogic.desktop-apps.window", "start": "https://pi.example/_pi-roam/sign-in/desktop-app/#<app>.<secret>" }
```

- `id`: `[a-z0-9]{10,32}`, the server's, unguessable enough never to clash. `name`: 1 to 80
  Unicode code points (`[...name].length`, never UTF-16 units), no control characters, no bidirectional
  overrides, no space at either end. Emoji with joiners do occur.
- `url`: what the app opens; `https:`, or `http:` for `localhost`, `127.0.0.1` and `[::1]` only.
- `start`: optional, on the same origin: opened in place of `url` until it worked once. It is a secret (it signs in as the
  person who installed). A launcher drops it from disk as soon as a navigation of the top page to the path of `url` commits
  (WebView2 `ContentLoading`, WebKit `didCommit`), not by the address later: Pi's page replaces that in place within moments. A
  start that did not get there is kept. It is never put on a command line, in a shortcut, in a log or in an error.
- A start that worked is remembered by its SHA-256 only. The same one coming again (a download opened a second time) is dropped:
  the app opens at `url`, or its running window comes forward.
- A launcher refuses a file that breaks a rule, in words, and opens nothing.

### The window (both systems)

- A normal window: the app's name as title, its icon, the page filling it. Its size and place are kept between starts
  (off-screen places corrected). Starting an app that runs brings its window forward: one window per app.
- Browser data of its own per app.
- The top page stays on the origin of `url`. A link elsewhere (http, https, mailto) opens in the person's default browser or
  mail program, requested once only: never by the app first. Any other scheme opens nothing. A new window (`target=_blank`,
  `window.open`), also one on the app's own origin, opens in the default browser, and only after a person's click; without one
  nothing opens. Frames inside the page are the page's business.
- Page dialogs (alert, confirm, prompt), file pickers, downloads (to the Downloads folder), and microphone and camera
  prompts for the app's own origin work.
- Reload (F5; Cmd+R on a Mac; Ctrl+R on Windows only when the page did not take it: a terminal in the page needs it for its
  history) and zoom work. A first page the Pi redirects to another origin shows a notice of the launcher's own naming that host,
  never an empty window. The page's process ended, or the Pi not reachable: a plain page of the
  launcher's own says so with Try again; it tries again by itself every few seconds while not reachable. A 502, 503 or 504 for the
  top page is not reachable too: a proxy in front of a stopped Pi.
- "Remove this app..." in the window's menu (Windows: the system menu; Mac: the app's menu) asks, then uninstalls it from this
  computer. It says that the app's sign-in stays in the list on the Pi until it is removed there too.

### Windows

Everything is under `%LOCALAPPDATA%\Pi Apps`, for the user alone, no administrator:

```text
launcher\<first 16 hex of its SHA-256>\pi-app.exe
apps\<id>\app.json  icon.ico  web\ (browser data)  window.json  install.json
```

`install.json` is the launcher's own: `{"v":1,"launcher":"<16 hex>","used":"<SHA-256 of a start that worked>"}`.

Shortcuts: `<name>.lnk` on the Desktop (the known folder, it may be in OneDrive) and in the Start menu under `Pi Apps`,
each `pi-app.exe --app <id>` with the app's icon and the AppUserModelID `badlogic.PiApps.<id>`. Characters a file name can't
have become `-`; a name taken by another file or app gets ` (2)`; installing the same id again replaces its own. Its own are found by their
AppUserModelID, so a renamed one is replaced and removed too. A reserved name gets a `-` (`CON-.lnk`), one too long for a path is
cut.

| Command | Does |
| --- | --- |
| `--app <id>` | opens the app |
| `--install <folder> [--open]` | installs from a folder holding `app.json` and `icon.ico`, itself as the launcher; removes the folder's `app.json` once taken |
| `--uninstall <id>` | closes its window, removes its shortcuts and folder; launchers no app uses go too, but for one a taskbar pin of an installed app names. An id that is not there is `ok` with no shortcuts |
| none, with a trailer | installs what the trailer carries, opens it; the installed launcher carries no trailer |
| none, without | says in a message box what this program is |

`--install` and `--uninstall` show no window; they write one line of JSON to standard output,
`{"ok":true,"shortcuts":["…"]}` or `{"ok":false,"error":"…"}`, and exit 0 or 1. The exe is a
windowed program: start it directly with its output as a pipe and wait for its exit (from PowerShell pipe it, `& pi-app.exe
--install <folder> | Out-String`, else PowerShell does not wait). `--open` does not keep that pipe open. An install over a running
app closes its window and opens it again when anything changed.

The trailer of a download: `<pi-app.exe><app.json bytes><icon.ico bytes><u32 json length><u32 ico length>PIAPP001`, little
endian, the magic 8 ASCII bytes at the very end. The launcher checks both lengths against the file.

### Mac

```text
~/Applications/Pi Apps/<name>.app/Contents/
  Info.plist           CFBundleIdentifier io.github.badlogic.pi-apps.<id>, CFBundleExecutable pi-app, CFBundleIconFile app
  MacOS/pi-app         universal (arm64, x86_64), macOS 14 or later
  Resources/app.icns  Resources/app.json (never with `start`)
~/Library/Application Support/Pi Apps/<id>/start   the start address, mode 600, until used
```

One POSIX shell script, `launcher/macos/install.sh`, does the install on both ways: it takes a folder
(`install.sh <folder> [--open]`) holding `pi-app`, `Info.plist`, `app.icns`, `app.json` and optionally `start`, builds the bundle
beside its place, signs it ad hoc (`codesign --force --sign -`), and moves it there in one step; the same id again replaces
its own bundle, also under a changed name; another bundle of that name gives ` (2)`. `uninstall.sh <id>` quits and removes it with its
data. Both answer the same line of JSON as on Windows (`"app":"<path>"` in place of `shortcuts`; `null` when there was nothing to remove).

The Terminal command's script is `launcher/macos/download.sh.template`: a line each for `{{install.sh}}`, `{{pi-app}}`,
`{{Info.plist}}`, `{{app.icns}}`, `{{app.json}}` and `{{start}}`, which the server fills with the file's base64 (`start` empty for
none). No name or address is in it as text, so nothing needs quoting for a shell.

### Both ways, both systems

- The JSON line is the last non-empty line of standard output, UTF-8, at most 64 KB. `error` never quotes `app.json`.
- The plugin runs an install on a connected computer without `--open`: a connection may have no desktop, and a window nobody sees
  would be the running one. A download opens the app.
- The plugin runs an uninstall from a fresh copy in a temporary folder, never from the installed launcher.
- Files copied over a connection have no mode: `install.sh` sets 755 on `pi-app` and 600 on `start`. `start` holds the address
  alone; readers trim it.
- `Info.plist` comes from `launcher/macos/Info.plist.template`, the Mac launcher's; the plugin fills `{{id}}` and `{{name}}`.
- `launcher/bin/SHA256SUMS` is `sha256sum`'s format; the server refuses a launcher that is not the one listed.

## Signing in

The plugin adds the sign-in provider `desktop-app` (`SignInProviders`). A link is for one app and one person, used once: 7 days
for a connected computer (it lies there where the sign-in itself will, and the icon may first be opened days later), 24 hours for
a download (a file is passed on easily), only its secret's hash kept. Redeemed, it signs that browser in as the
person, the identity's subject the app's id, its label `<name> (desktop app)`, and opens the app's address with
`location.replace`, so Back does not return to the link. A used or expired link opened by a browser that is signed in as that
app already goes on to the app's address as well: the first answer may have been lost on the way. So each app is a
sign-in of its own in the person's list, and removing an app ends it. Someone a thing is shared with signs in as themself, with
their own access and no more. Through a relay (Radius) such a sign-in does not count: the address is the Pi's own host name, and
without one only this device's own computer can be installed to (the sheet says why).

## Removing

An app is listed for the person who installed it. Remove ends its sign-in at once, then removes it from a connected computer when
that is reachable; else its icon stays and opens a signed-out page. A person removed from the Pi takes their rows with them.
