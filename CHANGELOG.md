# Changelog

## [0.2.5]

### Fixed

- On Android a widget's app can be a real one: its icon made the manifest's address longer than Android takes, so Chrome
  could only make a shortcut or ended without a word.
- The install page on Android no longer promises an icon: it asks to stay until it is there, and after half a minute says
  what to do if nothing came.

## [0.2.4]

### Changed

- **Install as app** is offered only for what has something to open: widgets, boards, documents and what plugins show. A
  machine, an MCP server, a model provider or a set of tools has its settings alone.
- The steps on an iPhone stand at the top of the page, where Safari's Share sheet doesn't cover them, and name View More before
  it is needed.

### Fixed

- On a phone that shows the Pi through Radius, **Home screen** opens the install page in a new tab. It opened in Radius's frame,
  where the browser showed nothing.
- A Pi without an address of its own says that its owner can add one, as someone a thing is shared with can't.
- A widget that draws on a canvas no longer stays blank in an app on a phone: one that takes its size once, as it starts,
  hears of it again once it has loaded.

## [0.2.3]

### Changed

- **Install as app** is no longer in Share and in the Share part of Settings: it has nothing to do with sharing. It is in the
  menu of a tab, the menu of a row in the sidebar, and Search. In Pi 1.12, which has no menu of a tab, the row stays.
- The steps for an old Pi app on Android lead to the thing itself and say where **Install as app** is there.

### Fixed

- **Install as app** stays in a tab's own menu on Pi Roam 1.13, which builds this plugin with the contracts of the 1.12 it was
  written for.

## [0.2.2]

### Fixed

- The steps on an iPhone say where Share is on iOS 27: behind the small lines in the address bar.

## [0.2.1]

### Fixed

- In a Pi app that was on an Android phone before Pi moved to `/pwa/`, **Install as app** says right away that it is an old
  one and how to go on, step by step, with a link to take along. It used to open a page whose steps named a menu that
  isn't there.
- On an iPhone, an install page opened inside an app leads to Safari: an app's window has no Share button.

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
