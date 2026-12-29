# The Mac launcher

The executable inside every desktop app of a Pi (Swift, AppKit, WKWebView), and the scripts that install and remove one.
What it has to do is in [docs/design.md](../../docs/design.md).

| File | Is |
| --- | --- |
| `src/` | the launcher: `AppFile.swift` the rules and the app's own files, `App.swift` the window, menu bar, quitting, removing, `Page.swift` the web view and where it may go, `Dialogs.swift` the page's dialogs and file pickers, `Downloads.swift` saving, `Removing.swift` telling the Pi and clearing what the Trash left |
| `Info.plist.template` | the bundle's Info.plist, `{{id}}` and `{{name}}` to fill |
| `install.sh`, `uninstall.sh` | what runs on the Mac |
| `download.sh.template` | the script behind the Terminal line, files to fill in |
| `build.sh` | builds `build/pi-app` on a Mac with Xcode or its command line tools |
| `test/` | the tests; `test/plugin.mjs` is what the plugin's server does, for them |

## What the server puts where

<!-- Exactly this: install.sh and the launcher refuse anything else. test/plugin.mjs does it. -->

The folder for `install.sh <folder> [--open]`, plain files, their modes do not matter:

| File | Holds |
| --- | --- |
| `pi-app` | `launcher/bin/pi-app-macos` |
| `Info.plist` | `Info.plist.template` with `{{id}}` and `{{name}}` replaced once each time they occur in the template (not in the name), the name with `&`, `<`, `>`, `"` and `'` escaped for XML |
| `app.icns` | the icon |
| `app.json` | `v`, `id`, `name`, `url`; never `start` |
| `start` | the start address alone, or no such file |

`install.sh` deletes the folder's `start` once it took it. The server deletes the folder, also after a failure.

`uninstall.sh <id> [--known]` runs from a copy in a temporary folder. It answers `{"ok":true,"app":null}` for an app that is not
there. Without `--known` the app tells the Pi first, and the answer has `"told":true` or `false` too.

The Terminal line `curl -fsSL '<address>' | sh` gets `download.sh.template` with each line that is only `{{file}}` replaced by the
base64 of that file: `{{install.sh}}`, `{{pi-app}}`, `{{Info.plist}}`, `{{app.icns}}`, `{{app.json}}`, `{{start}}` (an empty line
for none). In lines of 76 or in one, both work. Nothing goes into the script as text, so nothing needs quoting. The address
answers a link that is used up or gone with an error status: curl then says so and `sh` gets nothing.

## Building and testing

`.github/workflows/launcher-macos.yml` builds and tests on GitHub's Macs: macOS 15 for each push, on `main` also
macOS 26 and an Intel Mac. Started by hand (`gh workflow run launcher-macos.yml -f mutations=true`) it runs the broken rules, with
`-f only=files` one file of tests. By hand, on a Mac:

```sh
sh build.sh
node --test test/rules.test.mjs test/scripts.test.mjs
node --test test/window.test.mjs          # this and the next two take the screen and need Accessibility for the terminal
node --test test/files.test.mjs
node --test test/removing.test.mjs        # puts apps of its own into the Trash and into Applications
sh test/gatekeeper.sh <an installed app>  # a report
node test/mutations.mjs [words]...        # breaks each rule on purpose and expects its test to fail; an hour
```

`PI_APP=<path>` tests another launcher than the one just built, such as `launcher/bin/pi-app-macos`.

`launcher/bin/pi-app-macos` is the workflow's artifact, never one built by hand. After a change here: take `pi-app` from the
artifact `launcher-macos-15` of a green run, put it there, and write its line in `launcher/bin/SHA256SUMS`. The same sources give
the same file on the same runner image; the workflow warns when the file there is another than the one it built.

## Why it is so

- The launcher is signed ad hoc on the Mac it is installed on: an Apple processor runs nothing unsigned, and the seal covers the
  bundle's own `app.json`. Gatekeeper asks nothing about it because no file of it was downloaded by a browser.
- `pi-app --check <folder>` holds the rules, so `install.sh` and the running app can't disagree about them.
- A running app holds `~/Library/Application Support/Pi Apps/<id>/lock` open: it keeps the app to one process, and the scripts
  find the process by it.
- The app waits 0.8 seconds when it quits. WebKit writes localStorage up to half a second late, from processes that end with the
  app.
- A saved file comes into a folder of its own on the same disk (the system's place for replacing files) and is moved over the
  chosen one when it is whole.
- The app notes where its bundle is, with the bundle's number on the disk: macOS finds a file by its number also after a move and in
  the Trash, whose list an app may not read. What is left of an app is cleared only when its disk is here, the number is gone from it, nothing
  is at the old path, and neither macOS nor Spotlight knows another copy. `pi-app --installed` says for each what it kept and why.
- WebKit opens no dropped file by itself (tried with the launcher letting it): the launcher's own refusal is a second lock no test can
  see alone.
- `--tell-removed` runs as an app without a Dock icon, not as a mere background program: WebKit loads no page in one of those.
