# Desktop apps

Turns a widget, a board, a document, a session or a whole place of your Pi into an app on a Windows PC, a Mac or a
phone: an icon on the desktop or the home screen, a window with that one thing in it and nothing of Pi around it, its
own place in the taskbar or the Dock. It is still your Pi: what changes there changes in the app.

<a href="https://x.com/badlogicgames/status/2138192164408500333">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/install-and-remove-still.png">
  <img src="docs/install-and-remove.webp" width="360" alt="On a phone, Mario presses Install as app for the widget File Workbench and chooses a Windows PC. On the PC's screen beside the chat, the app's icon is on the desktop. He opens it, opens an Excel file from the desktop and changes a price, is asked before the file is saved, then uninstalls the app in Windows' Settings.">
</picture>
</a>

*A widget becomes an app on a Windows PC, opens an Excel file there, and is uninstalled again: filmed on a phone, shown at
twice the speed. [Watch it on X](https://x.com/badlogicgames/status/2138192164408500333), with a second video of a whole
session as an app.*

## Install

Into a running Pi (Pi Roam 1.12 or newer): **Add plugin** on the Plugins page with this repository's address, or from a
terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/badlogic/pi-roam-desktop-apps
```

## Make an app

1. Choose **Install as app** for what should become an app. It is in the ⋯ menu of its row in the sidebar, in
   **Search** for what is open, and in the menu of its tab: a right click on the tab, on a phone ⋯ beside it in the list
   of tabs. Pi 1.12 has no such menu: there it is in the thing's **Share** too. (The video still shows a button in the
   title bar.) In a session you choose: the session itself, or one of the things in it.
2. Give it a name and an icon: the thing's own symbol, the name's first letter, an emoji or a picture of yours.
3. Choose the computer:
   - **Connected computers** are the Windows PCs and Macs connected to this Pi that you may use. A press installs the app
     there. When others can use the computer too, it asks first: see below.
   - **Another computer:** for Windows you download one file and open it on the PC; for a Mac you copy one command into
     its Terminal.
   - **A phone or tablet:** see below.

On Windows the app is on the desktop and in the Start menu under **Pi Apps**, on a Mac in **Applications** in your home
folder under **Pi Apps**. Neither needs an administrator.

**Windows may warn of the download**, because it isn't signed: *Windows protected your PC*. Press **More info**, then
**Run anyway**. An app put on a connected computer brings no such question.

### On an iPhone or iPad

- **With the phone in your hand:** open your Pi there, **Install as app**, **Home screen**. From Pi's own app on the home
  screen this leads to Safari, as only a browser can add an app.
- **From a computer:** choose **Phone or tablet**. Scan the code it shows with the phone's camera; you need
  not be signed in there.

A page with the app's icon and name opens in Safari. Tap **Share**, **View More**, **Add to Home Screen**, **Add**: the last taps are
yours, as Apple lets no page do them. Then open the app once within a day: that signs it in.

The app has its own icon, fills the screen and is apart from Pi's own app and from your other ones. It needs no store.

### On Android

- **In Chrome:** open your Pi there, **Install as app**, **Home screen**, **Install**, and **Install** again in Chrome's
  own question.
- **From Pi's own app:** the same, but then **⋮**, **Add to Home screen** (or **Install and create shortcut**) and
  **Install**, twice. Chrome offers it in no other way there.
- **From a computer:** choose **Phone or tablet** and scan the code.

Where the phone's browser is signed in to your Pi as you, the app uses that sign-in: it has none of its own and isn't in
your list. It is signed out with the browser. Elsewhere it signs in by itself once and is in the list, until you sign in
there yourself.

If Pi's own app is on the phone too, your Pi has to be newer than 1.12, and its app on the phone has to have moved since:
open it once after the update and give Android time, which can take a day or two. Until then, or with Pi 1.12, Chrome
takes every page of your Pi for a part of that app and may say that yours is *installed already*. The way around it:
remove Pi's icon, **Keep Data** if Android asks, and add Pi again; then install your app. (With Pi 1.12 the other way
round: first your app, then Pi.) In an old Pi app, **Install as app** says these steps one by one, and gives you the link
to take along to Chrome.

In Firefox the page leads to Chrome, as an app can't be installed from there.

## It signs in as you

An app signs in by itself at its first start, as the person who installed it, once. So don't pass the downloaded file or
the command on: whoever opens it first is you. Unopened, a download is good for 24 hours, an app on a connected computer
for 7 days. The Mac's command can be fetched once: if it breaks off, get a new one. An iPhone's link or code works once
and for an hour, the icon it leads to for a day.

**On a computer that others use, they can be you.** An app's files lie in the user's folder there. Everyone who may use
that computer through your Pi, or have an agent work on it, can open them, and with them your Pi as you. The sheet names
these people and installs only after a second yes. It knows who has the computer now and in this Pi: not who gets it
later, and not who else sits at it. Your own agents that work there can open the files too.

**End sign-ins** ends your apps with everything else, also those you never opened: their links, commands and files are no
good any more.

Every app but one that uses its browser's on Android is a sign-in of its own: you see it among your sign-ins, and ending it there ends the app alone. Someone you
share a thing with can install it too. Their app is theirs: it signs in as them and shows what they may see, no more.

**Your settings → Desktop apps** lists your apps, where each is and when it was last opened. One that is signed out gets a
**New sign-in** there, the way it came: on the connected computer, or by a new download. On a phone it is **Add again**,
and the old icon is yours to remove. An app that was killed or crashed within a second of its first start may have lost
its sign-in: **New sign-in** helps there too. Apps themselves can't install apps or make new sign-ins: use your Pi in a
browser.

## Remove an app

Remove it where you remove any other app. Its icon, its window's data and its sign-in go; what you made in it stays on
your Pi.

- **Windows:** Settings, Installed apps. Or **Remove this app...** in the menu of the app's window (a press on its icon
  at the top left).
- **Mac:** drag it from Applications, Pi Apps to the Trash. Or **Remove This App...** in the app's menu.
- **iPhone:** in your Pi first, then hold its icon, **Delete Bookmark**, **Delete**. The phone tells your Pi
  nothing, so the icon's removal alone leaves the app in the list.
- **Android:** hold its icon, **App info**, **Uninstall**. One in your list: remove it there too.
- **In your Pi:** your list of apps, **Remove**. It signs out at once. From a connected computer it is taken off too; on
  any other its icon stays until you remove it there.

An app removed on its computer tells your Pi, which drops it from the list. It can't when the Pi isn't reachable, when
the app was never opened, or when it went into a Mac's Trash: then it stays in the list until you remove it there.

## Files on your computer

A widget can work with files of your computer: cut a video, read a table, change a picture.

- **Open:** choose a file in the widget, or drag one onto it from Explorer or Finder. Nothing of it leaves your computer
  unless the widget sends it somewhere.
- **Save:** your Pi asks first, then the system's dialog asks where. Choose the file you opened to save over it.
- An app reads no file you didn't give it, and writes none without asking each time.

Saving needs a Pi whose widgets have `pi.download`. Pi Roam 1.12.0 does not have it yet.

## What it needs

- **A host name for other computers.** An app opens the Pi at its own address (**Global settings → Public address**). A Pi
  reached only through Radius has none that an app can use; then apps can be installed on the Pi's own computer alone, and
  the sheet says so.
- For a phone the same host name, over `https`, reachable from the phone. Tried with iOS 26.5, iOS 27.2 and Chrome 149 and 159, on
  simulators.
- Windows 10 or 11 with the WebView2 runtime (Windows 11 has it), or macOS 14 or newer.
- For a connected computer the right to use it (**Use**) where the thing is.

## Good to know

- Links to other places and things stay in the window; a line on top leads back. Links to the web open in your browser.
- What was deleted, moved elsewhere or is no longer shared with you says so in its window. The app of a deleted thing is
  signed out within the hour and stays in the list until you remove it.
- An app shows one thing where it was when you installed it. After you moved it to another place, install it again.
- On an iPhone a file a widget saves opens in the phone's own view, with Share there.
- Agents can't install, remove or see apps.
- You can have 100 apps. One you downloaded and never opened in time can't be renewed: remove it and install it again.
- The plugin changes nothing in Pi itself. Nothing is downloaded from anywhere but your Pi.

## Developing

```sh
npm install --ignore-scripts
npm run check
npm test                       # needs Chrome or Chromium (CHROMIUM_BIN names one)
npm run test:rules             # breaks the rules one by one and sees their tests fail (some minutes)
```

`DESKTOP_APPS_SHOTS=<folder> npm test` leaves pictures of every screen there. `scripts/real.md` installs a widget on a real
computer, `scripts/iphone/README.md` puts one on an iPhone's simulator, `test/update.test.ts` updates a Pi that has apps
from an earlier version. `docs/design.md` says how the plugin and its launchers (`launcher/`) fit together.
