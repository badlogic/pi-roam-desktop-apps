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

One run at a time: two would see each other's apps. `test/desktop.test.mjs` moves the real mouse, types, fills a disk and takes
pictures of the screen: it runs only with `PI_TEST_REAL_INPUT=1`, on a build machine.

## A new exe

The workflow `Windows launcher` builds and tests each push that touches this folder. `launcher/bin/pi-app.exe` is its artifact
`pi-app-windows` from a run on `main` in which every test passed: put it there and its SHA-256 into `launcher/bin/SHA256SUMS`,
in a commit of its own. The same sources and compiler give the same bytes, so anyone can compare; another compiler, such as the
one on a PC, gives others.

`pi-app.ico` is drawn by `node icon.mjs`.
