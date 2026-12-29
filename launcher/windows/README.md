# The Windows launcher

One exe, `pi-app.exe`: installs a page of a Pi as an app of this PC, opens it in a window of its own, removes it. What it does
is agreed in `docs/design.md` ("The contract", "Windows"). Plain Win32 and the WebView2 Runtime that Windows brings; the static
C runtime, so nothing has to be installed beside it.

| File in `src` | Holds |
| --- | --- |
| `main.cpp` | the commands |
| `install.cpp` | installing, removing, the trailer of a download |
| `window.cpp` | an app's window: links, the start address, reloads, what a page may ask for |
| `guard.cpp` | the top page stays on its origin, with no request elsewhere |
| `saving.cpp` | downloads: the Save dialog, the old file whole until the new one is |
| `remove.cpp`, `entry.cpp`, `farewell.cpp` | removing with a question, Windows' list of installed apps, telling the Pi |
| `notice.cpp` | the launcher's own page: not reachable, stopped working |
| `app.cpp`, `json.cpp` | `app.json` and its rules, addresses, file names |
| `places.cpp`, `shortcuts.cpp`, `placement.cpp` | the folders and `install.json`, the two shortcuts, the window's place |
| `base.cpp` | files, strings, hashes |

## Build and test

```powershell
./build.ps1 -Test      # obj/pi-app.exe, and what the tests need. Takes the pinned WebView2 SDK from nuget.org once.
./test/run.ps1         # all tests; installs apps named "PiTest..." for you and removes them again
```

`test/desktop.test.mjs` moves the real mouse and types: it runs only with `PI_TEST_REAL_INPUT=1`, on a build machine. All but its
first and last test have not passed anywhere yet ("Not proved yet").

## The exe in launcher/bin

**The one there now was built on a PC** (`build.ps1`, Visual Studio 2022, MSVC 14.38), not by GitHub, because no runner was to
be had. Replace it by GitHub's before a release: whoever installs an app runs this file, and only the workflow shows what it was
made from.

The workflow `Windows launcher` builds and tests each push. Its artifact `pi-app-windows` is what ships: put `pi-app.exe` into
`launcher/bin` and its SHA-256 into `launcher/bin/SHA256SUMS`. The same sources and compiler give the same bytes; another
compiler gives others.

`pi-app.ico` is drawn by `node icon.mjs`.

## Not proved yet

These need a machine without a person, and wait for a run of the workflow: Ctrl+R and the zoom keys as real keys, a person's Allow
for the microphone, a drop from another program (tested through the browser's own drag events only), a full disk, the default
browser asking for a link once, the look of the app in Settings.
