// The plugin's texts people read.

import { formatTime } from "@earendil-works/pi-roam/v1";
import { desktopAppsPlugin } from "./plugin.ts";

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

/** "Ann, Ben and 2 more people", or the number alone when nobody can be named. */
function who(names: string, more: number, one: string, many: string, and: string): string {
	const rest = more === 1 ? one : `${more} ${many}`;
	if (more === 0) return names;
	return names === "" ? rest : `${names} ${and} ${rest}`;
}

const en = {
	app: "App window",
	install: "Install as app",
	provider: "Desktop app",
	settings: "Pi Apps",

	what: "What",
	whatToInstall: "What becomes an app",
	wholeSession: "The whole session",
	moreChoices: (count: number) => `${count} more`,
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
	connected: "Connected computers",
	looking: "Looking…",
	offline: "Offline",
	noComputers: "No Windows PC or Mac of yours is connected here.",
	agentsUse: "Your agents that work there can open the app's files, and with them your Pi as you.",
	othersUse: "others can use it",
	othersMay: "others may be able to use it",
	unknownTitle: (computer: string) => `Others may be able to use ${computer}`,
	othersTitle: (computer: string) => `Others can use ${computer}`,
	othersWho: (computer: string, names: string, more: number) =>
		`On ${computer} others can open files too, themselves or through an agent: ${who(names, more, "one more person", "more people", "and")}. With the files of this app they can open your Pi as you.`,
	unknownWho: (computer: string) =>
		`It can't be told who else can open files on ${computer}. With the files of this app anyone can open your Pi as you.`,
	installAnyway: "Install anyway",
	cancel: "Cancel",

	otherComputer: "Another computer or a phone",
	windowsPc: "Windows PC",
	windowsLine: "Downloads one file. Open it on the PC.",
	mac: "Mac",
	macLine: "Gives you one command for the Terminal.",
	phone: "Phone",
	phoneCodeLine: "Shows a QR code to scan with it.",
	thisPhone: "This phone",
	homeScreen: "Home screen",
	thisIphoneLine: "Opens Safari. There: Share, Add to Home Screen.",
	thisAndroidLine: "Opens the page that installs it.",
	phoneScan: "Scan this with the phone",
	phoneCode: "The app's link as a QR code",
	phoneHere: "The app's page opens",
	phoneHereLine: "It says how the app gets on the home screen.",
	phoneNoWay:
		"Not from here: Android counts everything at this address as part of the Pi app you are in. Copy the link and open it in Chrome.",
	phoneOpen: "Open it",
	copyLink: "Copy link",
	phoneLine: "It works once, within an hour, and the app signs in as you. Don't pass it on.",
	newLink: "New link",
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
	newCommand: "New command",
	macCommand: "Paste this into the Mac's Terminal",
	macCommandLine: "It installs the app and opens it. It works once, within 24 hours: if it breaks off, get a new one.",
	macNotPassedOn: "The app it installs signs in as you. Don't pass the command on.",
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
	stateWaiting: "never opened",
	stateIn: (at: number) => `last opened ${formatTime(at, DAY)}`,
	stateOut: "signed out",
	stateLate: "never opened in time",
	stateGone: "what it showed was deleted",
	stateScan: "link not opened yet",
	stateShared: "opened, signed in as its browser is",
	addAgain: "Add again",
	newSignIn: "New sign-in",
	newSignInOf: (name: string) => `New sign-in for ${name}`,
	remove: "Remove",
	removeOf: (name: string) => `Remove ${name}`,
	removeAsk: (name: string) => `Remove ${name}?`,
	removeOn: (computer: string) => `It signs out at once and is taken off ${computer}.`,
	removeThere: (how: string) =>
		`It signs out at once. Its icon stays on its computer until you remove it there. ${how}`,
	howWindows: "On Windows: Settings, Installed apps, or the menu of the app's window.",
	howMac: "On a Mac: drag it from Applications, Pi Apps to the Trash, or use the app's menu.",
	howPhone: "On the phone: hold its icon and remove it.",
	howIphone: "On an iPhone: hold its icon, Remove App, Delete from Home Screen.",
	howAndroid: "On Android: hold its icon, App info, Uninstall.",
	removeShared: (how: string) =>
		`It opens nothing any more. Its browser stays signed in to your Pi, as you signed in there. ${how}`,
	removedShared: (name: string, how: string) => `${name} is removed. ${how}`,
	removed: (name: string) => `${name} is removed.`,
	removedIcon: (name: string, how: string) =>
		`${name} is signed out. If its icon is still on the computer, remove it there. ${how}`,
	removedWhy: (name: string, why: string) =>
		`${name} is signed out, but its icon could not be taken off the computer: ${why}`,

	noTarget: "This is not here any more, or no longer shared with you.",
	noName: "Give the app a name.",
	peopleOnly: "Only people install apps.",
	noSuchApp: "This app was removed.",
	tooMany: (count: number) => `You have ${count} apps, which is as many as one person can have. Remove one first.`,
	neverOpened: "This app was never opened in time. Remove it and install it again.",

	targetGone: "What this app showed was deleted, so there is nothing to sign in to.",
	busy: "This app is being installed or removed right now. Try again in a moment.",
	noSignIn: "You are signed out. Sign in again.",
	fromApp: "An app can't install apps or make new sign-ins. Open your Pi in a browser for that.",
	unreachable: (computer: string) =>
		`${computer} can't be reached right now. It has to be on and connected to your Pi. Then try again.`,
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
	goneRemove: "You can remove this app in its window's menu.",
	failedTitle: "This didn't open",
	backTo: (name: string) => `Back to ${name}`,
};

const de: typeof en = {
	app: "App-Fenster",
	install: "Als App installieren",
	provider: "Desktop-App",
	settings: "Pi Apps",

	what: "Was",
	whatToInstall: "Was zur App wird",
	wholeSession: "Die ganze Sitzung",
	moreChoices: (count) => `${count} weitere`,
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
	connected: "Verbundene Computer",
	looking: "Wird geprüft…",
	offline: "Offline",
	noComputers: "Hier ist kein Windows-PC und kein Mac von dir verbunden.",
	agentsUse: "Deine Agenten, die dort arbeiten, können die Dateien der App öffnen und damit deinen Pi als du.",
	othersUse: "andere können ihn benutzen",
	othersMay: "vielleicht können andere ihn benutzen",
	unknownTitle: (computer) => `Vielleicht können andere ${computer} benutzen`,
	othersTitle: (computer) => `Andere können ${computer} benutzen`,
	othersWho: (computer, names, more) =>
		`Auf ${computer} können auch andere Dateien öffnen, selbst oder über einen Agenten: ${who(names, more, "eine weitere Person", "weitere Personen", "und")}. Mit den Dateien dieser App können sie deinen Pi als du öffnen.`,
	unknownWho: (computer) =>
		`Es lässt sich nicht feststellen, wer auf ${computer} sonst noch Dateien öffnen kann. Mit den Dateien dieser App lässt sich dein Pi als du öffnen.`,
	installAnyway: "Trotzdem installieren",
	cancel: "Abbrechen",

	otherComputer: "Ein anderer Computer oder ein Handy",
	windowsPc: "Windows-PC",
	windowsLine: "Lädt eine Datei herunter. Öffne sie auf dem PC.",
	mac: "Mac",
	macLine: "Gibt dir einen Befehl für das Terminal.",
	phone: "Handy",
	phoneCodeLine: "Zeigt einen QR-Code, den du damit scannst.",
	thisPhone: "Dieses Handy",
	homeScreen: "Startbildschirm",
	thisIphoneLine: "Öffnet Safari. Dort: Teilen, Zum Home-Bildschirm.",
	thisAndroidLine: "Öffnet die Seite, die sie installiert.",
	phoneScan: "Scanne das mit dem Handy",
	phoneCode: "Der Link der App als QR-Code",
	phoneHere: "Die Seite der App geht auf",
	phoneHereLine: "Sie sagt, wie die App auf den Startbildschirm kommt.",
	phoneNoWay:
		"Von hier aus geht es nicht: Android zählt alles an dieser Adresse zur Pi-App, in der du bist. Kopiere den Link und öffne ihn in Chrome.",
	phoneOpen: "Öffnen",
	copyLink: "Link kopieren",
	phoneLine: "Er geht einmal, innerhalb einer Stunde, und die App meldet sich als du an. Gib ihn nicht weiter.",
	newLink: "Neuer Link",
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
	newCommand: "Neuer Befehl",
	macCommand: "Füge das im Terminal des Macs ein",
	macCommandLine:
		"Er installiert die App und öffnet sie. Er geht einmal, innerhalb von 24 Stunden: Bricht er ab, hol dir einen neuen.",
	macNotPassedOn: "Die App, die er installiert, meldet als dich an. Gib den Befehl nicht weiter.",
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
	stateWaiting: "nie geöffnet",
	stateIn: (at) => `zuletzt geöffnet ${formatTime(at, DAY)}`,
	stateOut: "abgemeldet",
	stateLate: "nie rechtzeitig geöffnet",
	stateGone: "was sie zeigte, wurde gelöscht",
	stateScan: "Link noch nicht geöffnet",
	stateShared: "geöffnet, angemeldet wie ihr Browser",
	addAgain: "Noch einmal hinzufügen",
	newSignIn: "Neu anmelden",
	newSignInOf: (name) => `${name} neu anmelden`,
	remove: "Entfernen",
	removeOf: (name) => `${name} entfernen`,
	removeAsk: (name) => `${name} entfernen?`,
	removeOn: (computer) => `Die App wird sofort abgemeldet und von ${computer} entfernt.`,
	removeThere: (how) =>
		`Die App wird sofort abgemeldet. Ihr Symbol bleibt auf ihrem Computer, bis du sie dort entfernst. ${how}`,
	howWindows: "Unter Windows: Einstellungen, Installierte Apps, oder das Menü des App-Fensters.",
	howMac: "Auf einem Mac: Zieh sie aus Programme, Pi Apps in den Papierkorb, oder nimm das Menü der App.",
	howPhone: "Auf dem Handy: Halte ihr Symbol gedrückt und entferne es.",
	howIphone: "Auf einem iPhone: Halte ihr Symbol gedrückt, App entfernen, Vom Home-Bildschirm löschen.",
	howAndroid: "Unter Android: Halte ihr Symbol gedrückt, App-Info, Deinstallieren.",
	removeShared: (how) =>
		`Sie öffnet nichts mehr. Ihr Browser bleibt in deinem Pi angemeldet, denn dort hast du dich selbst angemeldet. ${how}`,
	removedShared: (name, how) => `${name} ist entfernt. ${how}`,
	removed: (name) => `${name} ist entfernt.`,
	removedIcon: (name, how) =>
		`${name} ist abgemeldet. Ist das Symbol noch auf dem Computer, entferne die App dort. ${how}`,
	removedWhy: (name, why) => `${name} ist abgemeldet, ließ sich aber nicht vom Computer entfernen: ${why}`,

	noTarget: "Das gibt es nicht mehr, oder es ist nicht mehr mit dir geteilt.",
	noName: "Gib der App einen Namen.",
	peopleOnly: "Nur Menschen installieren Apps.",
	noSuchApp: "Diese App wurde entfernt.",
	tooMany: (count) => `Du hast ${count} Apps, mehr kann eine Person nicht haben. Entferne zuerst eine.`,
	neverOpened: "Diese App wurde nie rechtzeitig geöffnet. Entferne sie und installiere sie neu.",

	targetGone: "Was diese App zeigte, wurde gelöscht. Es gibt nichts mehr, wofür sie sich anmelden könnte.",
	busy: "Diese App wird gerade installiert oder entfernt. Versuche es gleich noch einmal.",
	noSignIn: "Du bist abgemeldet. Melde dich neu an.",
	fromApp:
		"Eine App kann keine Apps installieren und keine neuen Anmeldungen machen. Öffne dafür deinen Pi im Browser.",
	unreachable: (computer) =>
		`${computer} ist gerade nicht erreichbar. Der Computer muss an und mit deinem Pi verbunden sein. Versuche es dann noch einmal.`,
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
	goneRemove: "Du kannst diese App im Menü ihres Fensters entfernen.",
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
		usedText:
			"In your Pi open Your settings, Pi Apps. Choose New sign-in for this app, or remove it and install it again.",
		other: "This browser is signed in to your Pi already",
		otherText: "The link is for the app's own window and stays good. Open the app by its icon.",
		removed: "The app is removed from your Pi",
		notRemoved: "Your Pi still lists this app",
		failed: "Your Pi didn't answer",
		tryAgain: "Try again",
		signedOut: "This app is signed out",
		signedOutText:
			"To use it again, open your Pi in a browser: Your settings, Pi Apps, New sign-in. If the app isn't listed there, remove it here and install it again.",
	},
	de: {
		signingIn: "Anmelden…",
		used: "Die Anmeldung dieser App wurde schon benutzt oder ist abgelaufen",
		usedText:
			"Öffne in deinem Pi „Deine Einstellungen“, dann „Pi Apps“. Wähle für diese App „Neu anmelden“, oder entferne sie und installiere sie neu.",
		other: "Dieser Browser ist schon in deinem Pi angemeldet",
		otherText: "Der Link ist für das Fenster der App und bleibt gültig. Öffne die App über ihr Symbol.",
		removed: "Die App ist aus deinem Pi entfernt",
		notRemoved: "Dein Pi führt diese App noch",
		failed: "Dein Pi antwortet nicht",
		tryAgain: "Noch einmal versuchen",
		signedOut: "Diese App ist abgemeldet",
		signedOutText:
			"Um sie wieder zu benutzen, öffne deinen Pi im Browser: „Deine Einstellungen“, „Pi Apps“, „Neu anmelden“. Steht die App dort nicht, entferne sie hier und installiere sie neu.",
	},
} as const;

/** The texts of the two pages a phone sees before the window (`phone-page.ts`), signed in as nobody too. */
export const PHONE_TEXTS = {
	en: {
		preparing: "Getting it ready…",
		failed: "Your Pi didn't answer",
		tryAgain: "Try again",
		install: "Install",
		phoneOnly: "Open this on a phone",
		phoneOnlyText: "It puts an app of your Pi on a phone's home screen. The link is still good.",
		used: "This link was used already or ran out",
		usedText: "Make a new one in your Pi: Install as app, or Your settings, Pi Apps, Add again.",
		noAddress: "This Pi has no address of its own",
		noAddressText: "Add a host name under Public address in it, then try again.",
		iosText: "Put it on your home screen:",
		iosSteps: [
			"Tap Share. It may be behind the ⋯ button.",
			"Tap Add to Home Screen. It may be behind View More.",
			"Leave Open as Web App on and tap Add.",
		],
		iosNote: "Then open it there within a day: the first start signs it in as you.",
		androidText: "One press puts it on your home screen.",
		looking: "Asking Chrome…",
		added: "It is on its way to your home screen",
		addedText: "Open it there. You can close this page.",
		inAppText: "Put it on your home screen:",
		inAppSteps: ["Tap ⋮ at the top right.", "Tap Add to Home screen.", "Tap Install, twice."],
		takenText:
			"Chrome doesn't offer to install it. Most likely Pi itself is installed as an app: Chrome counts everything at this address as part of it.",
		takenSteps: [
			"Best: give your Pi a second host name (Global settings, Public address). Apps are then installed from there.",
			"Or remove Pi's own app from this phone, reload this page, install this one, and add Pi again after it.",
		],
		takenNote: "In another browser than Chrome, look for Add to Home screen or Install in its menu.",
		removedHere: "This app was removed",
		removedHereText: "Hold its icon, App info, Uninstall.",
		otherPerson: "Someone else is signed in here",
		otherPersonText: "This app is another person's. Sign in to your Pi in this browser as them, or remove the app.",
		signedOutPhone: "Sign in to your Pi in this browser, or add the app again: Your settings, Pi Apps, Add again.",
	},
	de: {
		preparing: "Wird vorbereitet…",
		failed: "Dein Pi antwortet nicht",
		tryAgain: "Noch einmal versuchen",
		install: "Installieren",
		phoneOnly: "Öffne das auf einem Handy",
		phoneOnlyText: "Es bringt eine App deines Pi auf den Startbildschirm eines Handys. Der Link ist noch gültig.",
		used: "Dieser Link wurde schon benutzt oder ist abgelaufen",
		usedText:
			"Mach in deinem Pi einen neuen: „Als App installieren“, oder „Deine Einstellungen“, „Pi Apps“, „Noch einmal hinzufügen“.",
		noAddress: "Dieser Pi hat keine eigene Adresse",
		noAddressText: "Trage in ihm unter „Öffentliche Adresse“ einen Hostnamen ein und versuche es noch einmal.",
		iosText: "So kommt sie auf den Home-Bildschirm:",
		iosSteps: [
			"Tippe auf „Teilen“. Vielleicht steckt es hinter der Taste ⋯.",
			"Tippe auf „Zum Home-Bildschirm“. Vielleicht steckt es hinter „Mehr anzeigen“.",
			"Lass „Als Web-App öffnen“ an und tippe auf „Hinzufügen“.",
		],
		iosNote: "Öffne sie dort innerhalb eines Tages: Der erste Start meldet sie als dich an.",
		androidText: "Ein Druck bringt sie auf den Startbildschirm.",
		looking: "Chrome wird gefragt…",
		added: "Sie kommt gleich auf den Startbildschirm",
		addedText: "Öffne sie dort. Diese Seite kannst du schließen.",
		inAppText: "So kommt sie auf den Startbildschirm:",
		inAppSteps: [
			"Tippe oben rechts auf ⋮.",
			"Tippe auf „Zum Startbildschirm hinzufügen“.",
			"Tippe zweimal auf „Installieren“.",
		],
		takenText:
			"Chrome bietet das Installieren nicht an. Wahrscheinlich ist Pi selbst als App installiert: Chrome zählt alles an dieser Adresse dazu.",
		takenSteps: [
			"Am besten: Gib deinem Pi einen zweiten Hostnamen („Globale Einstellungen“, „Öffentliche Adresse“). Apps werden dann von dort installiert.",
			"Oder entferne die App von Pi selbst von diesem Handy, lade diese Seite neu, installiere diese App und danach Pi wieder.",
		],
		takenNote:
			"In einem anderen Browser als Chrome: Suche in seinem Menü nach „Zum Startbildschirm hinzufügen“ oder „Installieren“.",
		removedHere: "Diese App wurde entfernt",
		removedHereText: "Halte ihr Symbol gedrückt, App-Info, Deinstallieren.",
		otherPerson: "Hier ist jemand anderes angemeldet",
		otherPersonText:
			"Diese App gehört einer anderen Person. Melde dich in diesem Browser als sie in deinem Pi an, oder entferne die App.",
		signedOutPhone:
			"Melde dich in diesem Browser in deinem Pi an, oder füge die App noch einmal hinzu: „Deine Einstellungen“, „Pi Apps“, „Noch einmal hinzufügen“.",
	},
} as const;
