// The plugin's texts people read.

import { formatTime } from "@earendil-works/pi-roam/v1";
import { desktopAppsPlugin } from "./plugin.ts";

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

const en = {
	app: "App window",
	install: "Install as app",
	provider: "Desktop app",
	settings: "Desktop apps",

	what: "What",
	wholePlace: (name: string) => `${name}, all of it`,
	name: "Name",
	icon: "Icon",
	iconSymbol: "Symbol",
	iconLetter: "Letter",
	iconEmoji: "Emoji",
	iconPicture: "Picture",
	iconColour: (at: number) => `Colour ${at}`,
	iconPreview: "How the icon looks",
	emoji: "Emoji",
	choosePicture: "Choose a picture",
	badPicture: "That file is no picture this browser can read.",
	pictureRefused: "The icon can't be used. Choose another one.",

	where: "Where",
	connected: "Your computers",
	looking: "Looking…",
	offline: "Offline",
	noComputers: "No Windows PC or Mac of yours is connected here.",
	otherComputer: "Another computer",
	windowsPc: "Windows PC",
	windowsLine: "Downloads one file. Open it on the PC.",
	mac: "Mac",
	macLine: "Gives you one command for the Terminal.",
	othersCant:
		"This Pi has no address of its own yet, so no other computer can open it. Add a host name under Public address first.",
	noAddress:
		"This Pi has no address of its own that this computer reaches. Add a host name under Public address in Global settings first.",

	installing: (computer: string) => `Installing on ${computer}…`,
	preparing: "Getting it ready…",
	installedOn: (computer: string) => `Installed on ${computer}`,
	installedWindows:
		"It is on the desktop and in the Start menu under Pi Apps. Open it within 7 days: the first start signs it in as you.",
	installedMac:
		"It is in Applications in the home folder, under Pi Apps. Open it within 7 days: the first start signs it in as you.",
	downloaded: "The download has started",
	downloadedLine: "Open the file on the PC within 24 hours. It installs the app and opens it.",
	downloadedWarning:
		"The file isn't signed, so Windows may say it protected your PC. Press More info, then Run anyway.",
	notPassedOn: "The file signs in as you, once. Don't pass it on.",
	downloadAgain: "Download again",
	macCommand: "Paste this into the Mac's Terminal",
	macCommandLine: "It works once, within 24 hours. It installs the app and opens it.",
	macNotPassedOn: "The command signs in as you. Don't pass it on.",
	copy: "Copy",
	copied: "Copied",
	another: "Install another",
	done: "Done",
	tryAgain: "Try again",

	yourApps: "Your apps",
	appCount: (count: number) => (count === 1 ? "1 app" : `${count} apps`),
	noApps: "You have installed no apps yet. Open a widget, a document, a session or a place and choose Install as app.",
	appsHint: "Each app signs in as you on its computer. Removing one ends that at once.",
	download: "Download",
	onComputer: (computer: string) => `On ${computer}`,
	stateInstalling: "being installed",
	stateUnsure: "the connection ended while it was installed",
	stateFetch: "not downloaded yet",
	stateWaiting: "not opened yet",
	stateIn: (at: number) => `last used ${formatTime(at, DAY)}`,
	stateOut: "signed out",
	stateGone: "what it showed was deleted",
	newSignIn: "New sign-in",
	newSignInOf: (name: string) => `New sign-in for ${name}`,
	remove: "Remove",
	removeOf: (name: string) => `Remove ${name}`,
	removeAsk: (name: string) => `Remove ${name}?`,
	removeOn: (computer: string) => `It signs out at once and is taken off ${computer}.`,
	removeDownload:
		"It signs out at once. Its icon stays on the computer until you remove it there, in the app window's menu.",
	removed: (name: string) => `${name} is removed.`,
	removedIcon: (name: string) =>
		`${name} is signed out. Its icon may still be on the computer: remove it there, in the app window's menu.`,
	removedWhy: (name: string, why: string) =>
		`${name} is signed out, but its icon could not be taken off the computer: ${why}`,

	noTarget: "This is not here any more, or no longer shared with you.",
	noName: "Give the app a name.",
	peopleOnly: "Only people install apps.",
	noSuchApp: "This app was removed.",
	targetGone: "What this app showed was deleted, so there is nothing to sign in to.",
	busy: "This app is being installed or removed right now. Try again in a moment.",
	noSignIn: "Sign in again to download.",
	unreachable: (computer: string) => `${computer} can't be reached. Is it on and connected?`,
	notASystem: (computer: string) => `${computer} runs neither Windows nor macOS.`,
	tooOld: (computer: string, version: string) => `${computer} runs macOS ${version}. Apps need macOS 14 or newer.`,
	unsure: (computer: string) =>
		`The connection to ${computer} ended before it said whether the app is installed. Look there, or try again from Your apps.`,
	installFailed: (computer: string, why: string) => `It could not be installed on ${computer}: ${why}`,
	launcherFailed: (why: string) => `The computer said: ${why}`,
	launcherMissing: "This version of the plugin has no launcher for that computer.",
	launcherDamaged: "The launcher in this plugin is damaged. Install the plugin again.",

	goneTitle: "This isn't here any more",
	goneText: "It was deleted, moved, or is no longer shared with you.",
	failedTitle: "This didn't open",
	backTo: (name: string) => `Back to ${name}`,
};

const de: typeof en = {
	app: "App-Fenster",
	install: "Als App installieren",
	provider: "Desktop-App",
	settings: "Desktop-Apps",

	what: "Was",
	wholePlace: (name) => `${name}, alles davon`,
	name: "Name",
	icon: "Symbol",
	iconSymbol: "Zeichen",
	iconLetter: "Buchstabe",
	iconEmoji: "Emoji",
	iconPicture: "Bild",
	iconColour: (at) => `Farbe ${at}`,
	iconPreview: "So sieht das Symbol aus",
	emoji: "Emoji",
	choosePicture: "Bild wählen",
	badPicture: "Diese Datei ist kein Bild, das dieser Browser lesen kann.",
	pictureRefused: "Dieses Symbol geht nicht. Wähle ein anderes.",

	where: "Wo",
	connected: "Deine Computer",
	looking: "Wird geprüft…",
	offline: "Offline",
	noComputers: "Hier ist kein Windows-PC und kein Mac von dir verbunden.",
	otherComputer: "Ein anderer Computer",
	windowsPc: "Windows-PC",
	windowsLine: "Lädt eine Datei herunter. Öffne sie auf dem PC.",
	mac: "Mac",
	macLine: "Gibt dir einen Befehl für das Terminal.",
	othersCant:
		"Dieser Pi hat noch keine eigene Adresse, also kann ihn kein anderer Computer öffnen. Trage zuerst unter „Öffentliche Adresse“ einen Hostnamen ein.",
	noAddress:
		"Dieser Pi hat keine eigene Adresse, die dieser Computer erreicht. Trage zuerst in den globalen Einstellungen unter „Öffentliche Adresse“ einen Hostnamen ein.",

	installing: (computer) => `Wird auf ${computer} installiert…`,
	preparing: "Wird vorbereitet…",
	installedOn: (computer) => `Auf ${computer} installiert`,
	installedWindows:
		"Die App liegt auf dem Desktop und im Startmenü unter Pi Apps. Öffne sie innerhalb von 7 Tagen: Der erste Start meldet sie als dich an.",
	installedMac:
		"Die App liegt im Benutzerordner in Programme unter Pi Apps. Öffne sie innerhalb von 7 Tagen: Der erste Start meldet sie als dich an.",
	downloaded: "Der Download läuft",
	downloadedLine: "Öffne die Datei innerhalb von 24 Stunden auf dem PC. Sie installiert die App und öffnet sie.",
	downloadedWarning:
		"Die Datei ist nicht signiert. Windows meldet vielleicht, dass es deinen PC geschützt hat. Klicke auf Weitere Informationen, dann auf Trotzdem ausführen.",
	notPassedOn: "Die Datei meldet einmal als dich an. Gib sie nicht weiter.",
	downloadAgain: "Noch einmal herunterladen",
	macCommand: "Füge das im Terminal des Macs ein",
	macCommandLine: "Es geht einmal, innerhalb von 24 Stunden. Der Befehl installiert die App und öffnet sie.",
	macNotPassedOn: "Der Befehl meldet als dich an. Gib ihn nicht weiter.",
	copy: "Kopieren",
	copied: "Kopiert",
	another: "Noch eine installieren",
	done: "Fertig",
	tryAgain: "Noch einmal versuchen",

	yourApps: "Deine Apps",
	appCount: (count) => (count === 1 ? "1 App" : `${count} Apps`),
	noApps:
		"Du hast noch keine App installiert. Öffne ein Widget, ein Dokument, eine Sitzung oder einen Ort und wähle Als App installieren.",
	appsHint: "Jede App ist auf ihrem Computer als du angemeldet. Entfernst du eine, endet das sofort.",
	download: "Download",
	onComputer: (computer) => `Auf ${computer}`,
	stateInstalling: "wird installiert",
	stateUnsure: "die Verbindung brach beim Installieren ab",
	stateFetch: "noch nicht heruntergeladen",
	stateWaiting: "noch nicht geöffnet",
	stateIn: (at) => `zuletzt benutzt ${formatTime(at, DAY)}`,
	stateOut: "abgemeldet",
	stateGone: "was sie zeigte, wurde gelöscht",
	newSignIn: "Neu anmelden",
	newSignInOf: (name) => `${name} neu anmelden`,
	remove: "Entfernen",
	removeOf: (name) => `${name} entfernen`,
	removeAsk: (name) => `${name} entfernen?`,
	removeOn: (computer) => `Die App wird sofort abgemeldet und von ${computer} entfernt.`,
	removeDownload:
		"Die App wird sofort abgemeldet. Ihr Symbol bleibt auf dem Computer, bis du sie dort im Menü ihres Fensters entfernst.",
	removed: (name) => `${name} ist entfernt.`,
	removedIcon: (name) =>
		`${name} ist abgemeldet. Das Symbol ist vielleicht noch auf dem Computer: Entferne die App dort im Menü ihres Fensters.`,
	removedWhy: (name, why) => `${name} ist abgemeldet, ließ sich aber nicht vom Computer entfernen: ${why}`,

	noTarget: "Das gibt es nicht mehr, oder es ist nicht mehr mit dir geteilt.",
	noName: "Gib der App einen Namen.",
	peopleOnly: "Nur Menschen installieren Apps.",
	noSuchApp: "Diese App wurde entfernt.",
	targetGone: "Was diese App zeigte, wurde gelöscht. Es gibt nichts mehr, wofür sie sich anmelden könnte.",
	busy: "Diese App wird gerade installiert oder entfernt. Versuche es gleich noch einmal.",
	noSignIn: "Melde dich neu an, um herunterzuladen.",
	unreachable: (computer) => `${computer} ist nicht erreichbar. Ist der Computer an und verbunden?`,
	notASystem: (computer) => `Auf ${computer} läuft weder Windows noch macOS.`,
	tooOld: (computer, version) => `Auf ${computer} läuft macOS ${version}. Apps brauchen macOS 14 oder neuer.`,
	unsure: (computer) =>
		`Die Verbindung zu ${computer} brach ab, bevor klar war, ob die App installiert ist. Sieh dort nach oder versuche es unter Deine Apps noch einmal.`,
	installFailed: (computer, why) => `Die App ließ sich auf ${computer} nicht installieren: ${why}`,
	launcherFailed: (why) => `Der Computer meldet: ${why}`,
	launcherMissing: "Diese Version des Plugins hat keinen Starter für diesen Computer.",
	launcherDamaged: "Der Starter in diesem Plugin ist beschädigt. Installiere das Plugin neu.",

	goneTitle: "Das gibt es hier nicht mehr",
	goneText: "Es wurde gelöscht, verschoben oder ist nicht mehr mit dir geteilt.",
	failedTitle: "Das ließ sich nicht öffnen",
	backTo: (name) => `Zurück zu ${name}`,
};

export const messages = desktopAppsPlugin.messages({ en, de });

/**
 * The texts of the pages a browser shows signed in as nobody: no plugin runs there and nobody's language is known but the
 * browser's, so each page carries both and picks.
 */
export const SIGNED_OUT_TEXTS = {
	en: {
		signingIn: "Signing in…",
		used: "This app's sign-in was used already or ran out",
		usedText: "In your Pi open Your settings, Desktop apps, and choose New sign-in for this app.",
		failed: "Your Pi didn't answer",
		tryAgain: "Try again",
		signedOut: "This app is signed out",
		signedOutText:
			"To use it again, open your Pi in a browser: Your settings, Desktop apps, New sign-in. If the app isn't listed there, remove it here and install it again.",
	},
	de: {
		signingIn: "Anmelden…",
		used: "Die Anmeldung dieser App wurde schon benutzt oder ist abgelaufen",
		usedText: "Öffne in deinem Pi „Deine Einstellungen“, dann „Desktop-Apps“, und wähle für diese App Neu anmelden.",
		failed: "Dein Pi antwortet nicht",
		tryAgain: "Noch einmal versuchen",
		signedOut: "Diese App ist abgemeldet",
		signedOutText:
			"Um sie wieder zu benutzen, öffne deinen Pi im Browser: „Deine Einstellungen“, „Desktop-Apps“, „Neu anmelden“. Steht die App dort nicht, entferne sie hier und installiere sie neu.",
	},
} as const;
