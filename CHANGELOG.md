# Changelog

## [0.2.0]

### Added

- **Phones and tablets.** **Install as app** has **Home screen** on the phone itself, and a QR code on a computer. Each app
  has its own icon and name and fills the screen.
  - iPhone and iPad: added in Safari by Add to Home Screen; signs in by itself once.
  - Android: installed by Chrome. Where the browser is signed in as you, the app needs no sign-in of its own.
  - Android, when Pi's own app is on the phone too: this needs a Pi newer than 1.12, whose own app lives under `/pwa/`
    there. With 1.12, or until that phone's Pi app has moved after the update, Chrome may say that your app is installed
    already; the page then says what to do.
- **Install as app** is in a tab's own menu, with a Pi newer than 1.12. On 1.12 that one is missing, nothing else.
- An app whose Pi can't be reached says so, and goes on once it can.

### Changed

- **Install as app** is no button in the title bar any more: it is in the sidebar's menus, in Settings and Share, and in the
  command menu.

### Fixed

- Pi knows from its first moment on that an app's sign-in makes no links for other devices.

## [0.1.0]

### Added

- **Install as app** for a widget, a board, a document, a session, any other thing or a whole place: a name, an icon, and
  a Windows PC or a Mac, connected to the Pi or not.
- The window an app opens: its one thing, nothing of Pi around it.
- **Desktop apps** in your settings: your apps, a new sign-in for one that is signed out, and Remove.
- Before an app goes to a computer others can use, it names them and asks: with the app's files they can be you.
- An app removed on its computer goes from the list and is signed out.
- A computer that went away says so in plain words, turns grey, and comes back by itself.
- On a phone, what can become an app from a session is a list of its own.
