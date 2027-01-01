# Desktop apps: the design

A widget, board, document, session or any other thing or place of a Pi, installed as an app of its own: an icon on the
desktop or an iPhone's home screen, a window without Pi around it, its own taskbar or Dock entry. This page is what the parts agree on. A change to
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
   files over the machine's connection and runs the install there. Who else gets at that computer comes first: "Who else is on
   the computer".
2. **On any other computer**, for whoever may read the target, people it is shared with included: Windows, a download, one
   `<name>.exe` made for that install; Mac, one Terminal command (`curl -fsSL '<address>' | sh`), because an app downloaded by
   a browser without an Apple Developer ID signature is refused by Gatekeeper. Neither file is signed: the sheet says what
   Windows will warn of.

A person has at most 100 apps, of both ways together: each keeps an icon in the Pi, and anyone a thing is shared with can make
them. A download nobody fetched goes after a day. One that was fetched and never opened stays in the list and loses its icon once its
link ran out; it can only be removed and installed again.

A computer known to run neither Windows nor macOS is not listed, also while it is off; one that was never on since is, as offline.

### Who else is on the computer

An app keeps its start, later its browser's sign-in, in the person's own folder on the computer. Whoever may use that computer through
the Pi, or have an agent work on it, can read them there and be that person. So the server looks before each install and each New
sign-in on a connected computer (`computer-users.ts`), over every place that has the computer:

- people with **Use** there;
- people with **Read** alone, when the folders its sessions work in there overlap the apps' folders;
- people who may write to a session whose agents have **Work** there.

Others there: nothing is installed, the answer (`asks`) names them, and only a second call with the `key` of just these people installs.
Someone more since then makes it ask again. By name only those the person meets at the place anyway, the rest as a number. Only the
person's own agents: one line, no question. A look that fails, or takes more than 200,000 questions, counts as others.

It knows this Pi alone and this moment alone: not who sits at the computer or reaches it another way, and nobody is told when
someone gets the computer later. The user account on the computer has no lock against itself, so nothing on it can be hidden from an agent
that works as that user.

### A computer that stops answering

Every step on a computer has a deadline: a question 20 s, a file 2 min, a launcher 3 min, tidying 10 s. A launcher that ran into it
leaves the app as unsure in the list.
A connection that can't be made, at whatever step, is no reason a person can read: the sheet says that the computer can't be reached
now, has to be on and connected, and to try again. Radius's and SSH's own words tell it (`computers.ts`, `NO_CONNECTION`); after any
other failure the computer is asked something small, and silence is the same answer. A connection made once stands as made after the
computer went, so whether one is on is always asked. After a failure the sheet asks all of them again, and one that is off every 10 s. What an install that was cut off left is removed by the next one after an hour, by that computer's own
clock: the age is counted from the folder the install just made.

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
  computer ("Removing").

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
data. Both answer the same line of JSON as on Windows (`"app":"<path>"` in place of `shortcuts`; `null` when there was nothing to remove);
`uninstall.sh` without an option adds `"told":true|false`, whether the Pi heard of it.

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

### The Terminal command

The address in the command holds a key that fetches the script once and signs in nobody: a command is seen in process lists, shell
histories and proxies. The start is made as the script is sent, as a Windows file's is, and is in nothing but that answer. A fetch that
broke off has used the key up: the sheet says so and gives a new command. A `HEAD` uses nothing up.

### The address

The Pi's origin is worked out from its host names each time something is made: an install, a New sign-in, a file, a script. The one in
the row only tells where the last link was made and is never used again. Is there none any more, nothing is made: the sheet, the file and
the script say so, and the key stays good.

## Signing in

The plugin adds the sign-in provider `desktop-app` (`SignInProviders`). A link is for one app and one person, used once: 7 days
for a connected computer (it lies there where the sign-in itself will, and the icon may first be opened days later), 24 hours for
a download (a file is passed on easily), only its secret's hash kept. Redeemed, it signs that browser in as the
person, the identity's subject the app's id, its label `<name> (desktop app)`, and opens the app's address with
`location.replace`, so Back does not return to the link. A used or expired link opened by a browser that is signed in as that
app already goes on to the app's address as well: the first answer may have been lost on the way. So each app is a
sign-in of its own in the person's list, and removing an app ends it. Someone a thing is shared with signs in as themself, with
their own access and no more.

A link, a command's key and a file that was not fetched yet are good only while their person has a sign-in from before they were made
that never ended. So End sign-ins, which ends them all, ends every app that never started too, for good; signing out of one
browser does not, while another is left. The app's own earlier sign-in counts, so it is ended only once the new one is there.

In a browser that is signed in already, as another person or as the same one without the app, a link does nothing, says so and stays good
(409): it would take that sign-in's place without a word.

An app's sign-in makes no other, so nothing outlives its end: the server refuses it an install, a New sign-in, a download and a
Windows file, in words, and the provider says `linksDevices: false`, by which a Pi newer than 1.12.0 refuses it device links. Its list
and Remove stay.

Through a relay (Radius) such a sign-in does not count: the address is the Pi's own host name, and
without one only this device's own computer can be installed to (the sheet says why).

## Phones

An app on a phone is what its browser makes of a page with a web app manifest: no store, no file, no launcher. On an
iPhone no page can add one or open the dialog for it, so the person's taps are part of the way.

1. The sheet (`download` with `phone`) makes the app and answers `<origin>/x/badlogic.desktop-apps/phone#<app>.<key>`: a QR code on
   a computer, a press on the phone. The key is good for an hour and once; it is in the fragment, which no browser sends.
2. The page takes the key out of the address and posts it to `/phone/data`, on an iPhone alone: elsewhere the key stays good. The answer
   is the name, the icons and a **start**: a new secret that signs in, once, within a day. The key signs in nobody.
3. The page puts a manifest together, with the start in its `start_url` (`<window's address>#start=<app>.<start>`) and the icons as
   `data:` addresses. So no server ever sends a start in a manifest, and no address with a secret is fetched for an icon.
4. The app opens that address at every start. A script in the head of the window's page (`START_SCRIPT`), before anything else runs,
   takes the start out of the address. Without a sign-in it goes on to the sign-in page with it, else it is dropped.

- **Its own storage.** iOS gives each icon a browser of its own. So an app has a sign-in of its own, as on a computer, and Safari's
  or Pi's own is not touched. All rules of "Signing in" hold; the start is a link like any other.
- **From Pi's own app** on the home screen the link goes to Safari by `x-safari-https:`, which opens without a question. The share
  sheet of a home screen app has no Add to Home Screen.
- **The id** in the manifest is the app's own, so two apps, or an app and Pi, are never taken for one.
- **Removing.** The phone tells nobody. The list says how the icon is removed by hand; Remove in the Pi signs the app out.
- **Away.** The page is kept on the phone, so an app starts without the Pi. It then says that the Pi can't be reached, asks once a
  second, and goes on by itself.
- **No white screen.** iOS shows nothing of a home screen app until the manifest its page names has come, and it asks for that as the
  link is read. A Pi that takes the request and never answers (a phone outside its VPN) left the app white, our notice below it.
  So the script puts `manifest-src 'none'` in the head before the link. The app was made from a manifest of its own and needs none.
- **Zoom.** iOS zooms in on a small field and stays there. In an app `maximum-scale=1` stops that.

### Android

The same page and key (`system: "android"`), and a manifest made on the phone. What differs:

- **A scope of its own.** Chrome takes every address below an installed app's scope for a part of it, and installs nothing there. So
  an app has id, scope and start below `/phone/app/<app>/`, and Pi's own app lives below `/pwa/` in a Pi newer than 1.12. An older one covers all
  of the Pi: the page then says how to get around it. Whether the Pi has moved shows in `/pwa/…/page.css` being a stylesheet; whether
  the app on that phone has, nothing tells.
- **A short manifest.** Chrome keeps the manifest's address, the picture in it, as one value of the app it has made, and Android refuses an
  app with a value of more than 32,768 characters: then only a shortcut comes, or nothing. So the picture is in it once, and smaller
  where it has to be. No browser tells how an install ends: the page says what to do if nothing came.
- **A frame.** An app opens `phoneShell`, which shows the window in a frame. Pi's page writes addresses of its own, and out of the
  scope Chrome shows its bar. Only the window may be framed, and only by the Pi's own pages (`window-frame`). A reload makes the
  frame anew where it was; the old one's steps in the history are gone over, or Back would do nothing for as many presses.
- **The browser's sign-in.** Apps share Chrome's storage. Is it signed in as the app's person, the answer has no start, and the row goes:
  nothing is left to end. What the app shows is in its address (`open`), so it needs no row. Is nobody signed in, it has a start and a
  row, kept in the browser's storage and never in the manifest, which Google sees; once its person signs in there it gives both up
  (`/phone/shared`). Is someone else signed in, the key stays good and the page says so: a browser has one sign-in.
- **From Pi's own app** no link leads to the browser: Chrome keeps `_blank`, `intent:` and `googlechrome:` in the app. But a new window of
  it has Chrome's menu, and that Add to Home screen, outside `/pwa/`. Chrome never prompts there.
- **An old Pi app's window** (`isOldPiApp`) says nothing of itself: display mode, sizes and referrer are the newer one's. But the newer one's
  pages are under `/pwa/`, and its start leaves Pi's worker's mark (the cache `pi-roam-app-started`), which the old one lacks. There the
  sheet makes no link and opens nothing: it says the way around, in the order of the screens, the link to copy first, as the window
  goes with the icon. Where the Pi itself hasn't moved, this app goes before Pi, which would cover the phone again. The install page
  says the same to whoever gets there otherwise.
- **Other browsers.** Samsung Internet gets its own menu's words. Firefox and a page inside another app lead to Chrome, with the key
  unused: Firefox's own Add to Home screen made only a link to the install page (tried with a certificate it didn't trust).

## Files on the person's computer

A widget works with local files through the web's own means; the launcher gives it no file access of its own, and nothing is
uploaded unless the widget sends it somewhere.

- **Open:** `<input type=file>` (several files, folders where the browser can) shows the system's dialog. A file dragged from
  Explorer or Finder onto the page, also onto a widget's frame, arrives as a drop event. A drop the page does not take does nothing:
  it never opens the file in the window or navigates. Files are read as the page asks for them, so a video of several GB opens
  without being copied into memory first.
- **Save:** every download of the page (a widget's `pi.download`, which Pi asks about first) opens the system's Save dialog with the
  suggested name, in the folder used last by this app (at first Downloads). Choosing the file that was opened, and saying yes to the
  system's "replace?", saves over it. Cancel cancels. A save that fails (disk full, no right) says so and leaves no half file; a
  replaced file stays whole until the new one is complete. On a Mac the new file grows in the system's own folder for replacing
  files, on the same disk as the chosen one, and moves over it once whole: nothing shows beside it meanwhile. Only a disk without such a
  folder (some network disks) gets a hidden one beside the file.
- **Not offered:** writing to a file without a dialog each time, reading a folder without being asked, running programs. That
  would need permissions of its own.

## Removing

People remove an app where they remove any other. Each way ends in the same state: no icon, no window, no browser data, and the
app's sign-in ended on the Pi.

| Where | Windows | Mac |
| --- | --- | --- |
| The system | Settings, Installed apps: every app is listed with its name, icon and "Pi Apps" as publisher | drag it to the Trash from `~/Applications/Pi Apps` |
| The app itself | "Remove this app..." in the system menu | "Remove This App..." in the app's menu |
| The Pi | Your apps, Remove (a connected computer: the files go too) | the same |

An iPhone: "Phones".

- **From the Pi** the app's link and sign-in end first, before anything is asked of a computer and also while an install of it
  hangs. Then a connected computer is asked to uninstall it. The list says how to remove an app where the Pi doesn't reach.

- **Windows' list:** `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\PiApps.<id>` (DisplayName, DisplayIcon, Publisher,
  UninstallString `pi-app.exe --remove <id>`, QuietUninstallString `pi-app.exe --uninstall <id>`, InstallLocation, NoModify, NoRepair).
  `--remove <id>` asks in a small dialog, removes, and says what happened if it failed. A half-removed app's entry stays usable.
- **The question** names the app and says what goes and what stays: "Budget is removed from this computer. What you made in it stays
  on your Pi." No second question.
- **Telling the Pi:** before its files go, the launcher opens `<origin>/_pi-roam/sign-in/desktop-app/removed` in the app's own browser
  data (a hidden web view when no window is open). That page posts with the sign-in it finds there, the server ends that app's sign-in
  and drops it from the list, and the page sets its fragment to `#done` or `#failed`. The launcher waits 5 seconds at most and then
  removes the files in any case; when the Pi was not told, it says the app is still in Your apps there. The server acts only on the
  very app the sign-in belongs to: a browser signed in otherwise, or not at all, is `#failed` and nothing changes. So is an app that
  was never opened, and one the Pi has ended already. `--uninstall`, which the plugin and the quiet way use, tells the Pi too, but not when the plugin
  passes `--known`, since the Pi has ended it already.
- **The Trash on a Mac** tells nobody. Whenever any Pi app starts, or is installed, it clears what is left of apps whose bundle is
  neither installed nor in the Trash (`~/Library/Application Support/Pi Apps/<id>`, their WebKit data, preferences and saved state).
  The Pi keeps such an app in Your apps, with when it was last opened, until it is removed there.
- **Only the desktop icon deleted:** the app is still in the Start menu and in Settings. Installing again brings the icon back.
- A person removed from the Pi takes their rows with them. Where a target is gone, the window says so and that the app can be
  removed from its menu.
