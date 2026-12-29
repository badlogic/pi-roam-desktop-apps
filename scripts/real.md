# On a real computer

The tests use launchers and computers that stand in. This is the way through the real ones.

## Installing and removing, by itself

A Pi of the test's own installs a widget over SSH with the launchers in `launcher/bin`, installs it again, removes it, and
looks each time at what is on the computer. Nothing of a running Pi is touched, nothing is opened:

```sh
DESKTOP_APPS_COMPUTER='{"host":"192.168.1.20","port":22,"user":"me","identityFile":"/home/me/.ssh/id"}' \
  node --import @earendil-works/pi-roam/v1/testing/register --test test/real.test.ts
```

## The whole way, by hand

In a Pi with a host name (**Global settings → Public address**), the plugin installed, and the computer connected to it.

1. Open a widget, **Install as app**, give it a name with an umlaut and an emoji, choose a picture, press the computer.
   It says *Installed on …*.
2. On the computer: the icon is on the desktop and in the Start menu under Pi Apps (Mac: in Applications in the home
   folder, under Pi Apps), with the name and the picture.
3. Open it. The widget fills the window, nothing of Pi is around it, the window has the app's name. **Your settings →
   Desktop apps** says *last used* today, **Sign-ins** lists *<name> (desktop app)*.
4. Close it and open it again: no sign-in page shows. Restart the Pi while it is open: the window says so and comes back.
5. Delete the widget: the window says *This isn't here any more*.
6. **Your settings → Desktop apps → Remove**: the window signs out, the icons are gone.
7. With **Another computer**, on a PC or Mac that is not connected:
   - Windows: download the file, open it, *More info*, *Run anyway*. The app opens signed in. Open the file a second time:
     the app comes to the front, still signed in.
   - Mac: paste the command into Terminal. The app opens signed in. Run the command a second time: it says that it was
     used, and the app stays signed in. **New command** in the sheet gives one that works.
8. Give someone else **Use** of the computer and install once more: the sheet names them and asks. **End sign-ins** for
   yourself: an app that was never opened says that its sign-in is not good any more.
9. As someone the widget alone is shared with: the same download. The window shows the widget; nothing else of the Pi can
   be reached from it.
10. End the app's sign-in under **Sign-ins**, open the app: *This app is signed out*. **New sign-in** in the list brings it
   back.

What the installed files look like is in `docs/design.md`, "Windows" and "Mac". No file but the app's own `app.json` (on a
Mac `start`) may hold the start address, and neither once the app was open:

```powershell
Select-String -Path "$env:LOCALAPPDATA\Pi Apps\apps\*\app.json" -Pattern '"start"'
```

```sh
find ~/Library/Application\ Support/Pi\ Apps -name start
```
