// The plugin's texts people read.

import { formatTime } from "@earendil-works/pi-roam/v1";
import { desktopAppsPlugin } from "./plugin.ts";

/**
 * What to do where the phone's Pi app is an old one (`isOldPiApp`), in the sheet and on the install page alike, in the
 * order of what is on the screen. The link comes first: with its icon goes the window that has it.
 */
type OldPi = Record<
	| "title"
	| "text"
	| "copy"
	| "remove"
	| "paste"
	| "addPi"
	| "install"
	| "installThere"
	| "installFirst"
	| "installHere"
	| "piAfter",
	string
>;
const OLD_PI: { readonly en: OldPi; readonly de: OldPi } = {
	en: {
		title: "Pi's app on this phone is an old one",
		text: "No other app of your Pi can be installed beside it. Add Pi again, then this one:",
		copy: "Copy the link below.",
		remove: "Remove Pi's icon: hold it, App info, Uninstall. If Android asks about its data, keep it.",
		paste: "Open Chrome and paste the link into the address bar.",
		addPi: "Tap your circle at the top right, then Add to home screen.",
		install: "Go back. Then ☰, Search, Install as app, Home screen.",
		installThere: "Go back and open what becomes the app. There: ☰, Search, Install as app, Home screen.",
		installFirst: "There: ☰, Search, Install as app, Home screen.",
		installHere: "There: Install.",
		piAfter: "Then add Pi again: Chrome's ⋮, Add to Home screen.",
	},
	de: {
		title: "Die App von Pi auf diesem Handy ist eine alte",
		text: "Neben ihr lässt sich keine andere App deines Pi installieren. Füge Pi neu hinzu, dann diese:",
		copy: "Kopiere den Link unten.",
		remove:
			"Entferne das Symbol von Pi: gedrückt halten, „App-Info“, „Deinstallieren“. Fragt Android nach den Daten, behalte sie.",
		paste: "Öffne Chrome und füge den Link in die Adresszeile ein.",
		addPi: "Tippe oben rechts auf deinen Kreis, dann auf „Zum Home-Bildschirm hinzufügen“.",
		install: "Geh zurück. Dann ☰, „Suchen“, „Als App installieren“, „Home-Bildschirm“.",
		installThere:
			"Geh zurück und öffne, was zur App wird. Dort: ☰, „Suchen“, „Als App installieren“, „Home-Bildschirm“.",
		installFirst: "Dort: ☰, „Suchen“, „Als App installieren“, „Home-Bildschirm“.",
		installHere: "Dort: „Installieren“.",
		piAfter: "Füge danach Pi wieder hinzu: in Chrome ⋮, „Zum Startbildschirm hinzufügen“.",
	},
};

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
	settings: "Desktop apps",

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
	phone: "Phone or tablet",
	phoneCodeLine: "Shows a QR code to scan with it.",
	thisPhone: "This phone",
	thisIphone: "This iPhone",
	homeScreen: "Home screen",
	thisIphoneLine: "In Safari: Share, Add to Home Screen.",
	thisAndroidLine: "Opens the page that installs it.",
	oldPiTitle: OLD_PI.en.title,
	oldPiText: OLD_PI.en.text,
	oldPiCopy: OLD_PI.en.copy,
	oldPiRemove: OLD_PI.en.remove,
	oldPiPaste: OLD_PI.en.paste,
	oldPiAddPi: OLD_PI.en.addPi,
	oldPiInstall: OLD_PI.en.install,
	oldPiInstallFirst: OLD_PI.en.installFirst,
	oldPiPiAfter: OLD_PI.en.piAfter,
	phoneScan: "Scan this with the phone's camera",
	phoneCode: "The app's link as a QR code",
	phoneHere: "The app's page opens",
	phoneHereLine: "It says how the app gets on the home screen.",
	phoneOpen: "Open it",
	copyLink: "Copy link",
	phoneLine: "It works once, within an hour, and the app signs in as you. Don't pass it on.",
	newLink: "New link",
	othersCant:
		"This Pi has no address of its own yet, so no other computer or phone can open it. Its owner can add a host name: Global settings, Public address.",
	noAddress:
		"This Pi has no address of its own that this computer reaches. Its owner can add a host name: Global settings, Public address.",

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
	howIphone: "On an iPhone: hold its icon, Delete Bookmark, Delete.",
	howAndroid: "On Android: hold its icon, App info, Uninstall.",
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
	goneRemovePhone: "You can remove this app in your Pi: Your settings, Desktop apps.",
	failedTitle: "This didn't open",
	backTo: (name: string) => `Back to ${name}`,
};

const de: typeof en = {
	app: "App-Fenster",
	install: "Als App installieren",
	provider: "Desktop-App",
	settings: "Desktop-Apps",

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
	phone: "Handy oder Tablet",
	phoneCodeLine: "Zeigt einen QR-Code, den du damit scannst.",
	thisPhone: "Dieses Handy",
	thisIphone: "Dieses iPhone",
	homeScreen: "Home-Bildschirm",
	thisIphoneLine: "In Safari: Teilen, Zum Home-Bildschirm.",
	thisAndroidLine: "Öffnet die Seite, die sie installiert.",
	oldPiTitle: OLD_PI.de.title,
	oldPiText: OLD_PI.de.text,
	oldPiCopy: OLD_PI.de.copy,
	oldPiRemove: OLD_PI.de.remove,
	oldPiPaste: OLD_PI.de.paste,
	oldPiAddPi: OLD_PI.de.addPi,
	oldPiInstall: OLD_PI.de.install,
	oldPiInstallFirst: OLD_PI.de.installFirst,
	oldPiPiAfter: OLD_PI.de.piAfter,
	phoneScan: "Scanne das mit der Kamera des Handys",
	phoneCode: "Der Link der App als QR-Code",
	phoneHere: "Die Seite der App geht auf",
	phoneHereLine: "Sie sagt, wie die App auf den Home-Bildschirm kommt.",
	phoneOpen: "Öffnen",
	copyLink: "Link kopieren",
	phoneLine: "Er geht einmal, innerhalb einer Stunde, und die App meldet sich als du an. Gib ihn nicht weiter.",
	newLink: "Neuer Link",
	othersCant:
		"Dieser Pi hat noch keine eigene Adresse, also kann ihn kein anderer Computer und kein Handy öffnen. Wem der Pi gehört, kann einen Hostnamen eintragen: Globale Einstellungen, „Öffentliche Adresse“.",
	noAddress:
		"Dieser Pi hat keine eigene Adresse, die dieser Computer erreicht. Wem der Pi gehört, kann einen Hostnamen eintragen: Globale Einstellungen, „Öffentliche Adresse“.",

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
	howIphone: "Auf einem iPhone: Halte ihr Symbol gedrückt, „Lesezeichen löschen“, „Löschen“.",
	howAndroid: "Unter Android: Halte ihr Symbol gedrückt, „App-Info“, „Deinstallieren“.",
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
	goneRemovePhone: "Du kannst diese App in deinem Pi entfernen: „Deine Einstellungen“, „Desktop-Apps“.",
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
			"In your Pi open Your settings, Desktop apps. Choose New sign-in for this app (on a phone Add again), or remove it and install it again.",
		other: "This browser is signed in to your Pi already",
		otherText: "The link is for the app's own window and stays good. Open the app by its icon.",
		removed: "The app is removed from your Pi",
		notRemoved: "Your Pi still lists this app",
		failed: "Your Pi didn't answer",
		tryAgain: "Try again",
		away: "Your Pi can't be reached",
		awayText: "This goes on by itself once it can. Are you online, and is your Pi running?",
		signedOut: "This app is signed out",
		signedOutText:
			"To use it again, open your Pi in a browser: Your settings, Desktop apps, New sign-in (on a phone Add again). If the app isn't listed there, remove it here and install it again.",
	},
	de: {
		signingIn: "Anmelden…",
		used: "Die Anmeldung dieser App wurde schon benutzt oder ist abgelaufen",
		usedText:
			"Öffne in deinem Pi „Deine Einstellungen“, dann „Desktop-Apps“. Wähle für diese App „Neu anmelden“ (auf einem Handy „Noch einmal hinzufügen“), oder entferne sie und installiere sie neu.",
		other: "Dieser Browser ist schon in deinem Pi angemeldet",
		otherText: "Der Link ist für das Fenster der App und bleibt gültig. Öffne die App über ihr Symbol.",
		removed: "Die App ist aus deinem Pi entfernt",
		notRemoved: "Dein Pi führt diese App noch",
		failed: "Dein Pi antwortet nicht",
		tryAgain: "Noch einmal versuchen",
		away: "Dein Pi ist nicht erreichbar",
		awayText: "Sobald er es ist, geht es von selbst weiter. Bist du online, und läuft dein Pi?",
		signedOut: "Diese App ist abgemeldet",
		signedOutText:
			"Um sie wieder zu benutzen, öffne deinen Pi im Browser: „Deine Einstellungen“, „Desktop-Apps“, „Neu anmelden“ (auf einem Handy „Noch einmal hinzufügen“). Steht die App dort nicht, entferne sie hier und installiere sie neu.",
	},
} as const;

/** The texts of the page that puts an app on a phone (`phone-page.ts`), signed in as nobody too. */
export const PHONE_TEXTS = {
	en: {
		preparing: "Getting it ready…",
		failed: "Your Pi didn't answer",
		tryAgain: "Try again",
		phoneOnly: "Open this on a phone or tablet",
		phoneOnlyText: "It puts an app of your Pi on the home screen there. The link is still good.",
		install: "Install",
		installing: "Chrome installs it, which can take a minute. Stay on this page until its icon is there.",
		notThere: "Its icon isn't on the home screen?",
		notThereSteps: [
			"Look among all apps too: swipe up on the home screen.",
			"If Chrome asks to add it to the home screen, do so.",
			"If it is nowhere, try again and stay on this page.",
		],
		added: "Its icon comes to your home screen",
		addedText: "Open it there. You can close this page.",
		looking: "Asking the browser…",
		leaveApp: "Go on in a window of its own",
		goOn: "Open it",
		oldPi: OLD_PI.en,
		copyLink: "Copy link",
		copied: "Copied",
		leaveIphone: "Go on in Safari",
		leaveIphoneText: "Only Safari can add an app, and this is one.",
		openSafari: "Open Safari",
		useChrome: "Go on in Chrome",
		useChromeText: "This browser can't install it as an app. The link is still good.",
		openChrome: "Open Chrome",
		otherPerson: "Someone else is signed in here",
		otherPersonText:
			"This browser is signed in to your Pi as another person. Sign out there, then open the link again. It is still good.",
		androidText: "Put it on your home screen:",
		chromeSteps: [
			"Tap ⋮ at the top right.",
			"Tap Add to Home screen, or Install and create shortcut.",
			"Tap Install, twice.",
		],
		samsungSteps: ["Tap ☰ at the bottom right.", "Tap Add to, then Home screen.", "Tap Add."],
		covered:
			"Does it say that the app is installed already? Then Pi's own app on this phone is in the way. Remove its icon (keep its data, if Android asks), install this one, then add Pi again.",
		coveredMoved:
			"Does it say that the app is installed already? Then Pi's own app on this phone is an old one. Remove its icon (keep its data, if Android asks), install this one, then add Pi again. Or open Pi once: the phone renews it within a day or two, and then this works.",
		signedOut: "This app is signed out",
		signedOutText: "Open your Pi in this phone's browser and sign in. Then open this app again.",
		signedOutOwn:
			"Open your Pi in this phone's browser and sign in, or add the app again: Your settings, Desktop apps, Add again. If it isn't listed there, uninstall it here.",
		used: "This link was used already or ran out",
		usedText: "Make a new one in your Pi: Install as app, or Your settings, Desktop apps, Add again.",
		iosText: "Put it on your home screen:",
		iosSteps: [
			"Tap Share (behind •••, on iOS 27 behind ≡ in the address bar), then View More, if it is there.",
			"Tap Add to Home Screen. You may have to scroll down.",
			"Leave Open as Web App on and tap Add.",
		],
		iosNote: "Then open it there within a day: the first start signs it in as you.",
	},
	de: {
		preparing: "Wird vorbereitet…",
		failed: "Dein Pi antwortet nicht",
		tryAgain: "Noch einmal versuchen",
		phoneOnly: "Öffne das auf einem Handy oder Tablet",
		phoneOnlyText: "Es bringt dort eine App deines Pi auf den Startbildschirm. Der Link ist noch gültig.",
		install: "Installieren",
		installing: "Chrome installiert sie, das kann eine Minute dauern. Bleib auf dieser Seite, bis ihr Symbol da ist.",
		notThere: "Ihr Symbol ist nicht auf dem Startbildschirm?",
		notThereSteps: [
			"Sieh auch unter allen Apps nach: Wische auf dem Startbildschirm nach oben.",
			"Fragt Chrome, ob sie auf den Startbildschirm soll, füge sie hinzu.",
			"Ist sie nirgends, versuch es noch einmal und bleib auf dieser Seite.",
		],
		added: "Ihr Symbol kommt auf den Startbildschirm",
		addedText: "Öffne sie dort. Diese Seite kannst du schließen.",
		looking: "Der Browser wird gefragt…",
		leaveApp: "Weiter in einem eigenen Fenster",
		goOn: "Öffnen",
		oldPi: OLD_PI.de,
		copyLink: "Link kopieren",
		copied: "Kopiert",
		leaveIphone: "Weiter in Safari",
		leaveIphoneText: "Nur Safari kann eine App hinzufügen, und das hier ist eine.",
		openSafari: "Safari öffnen",
		useChrome: "Weiter in Chrome",
		useChromeText: "Dieser Browser kann sie nicht als App installieren. Der Link ist noch gültig.",
		openChrome: "Chrome öffnen",
		otherPerson: "Hier ist jemand anderes angemeldet",
		otherPersonText:
			"Dieser Browser ist als eine andere Person in deinem Pi angemeldet. Melde sie dort ab und öffne den Link noch einmal. Er ist noch gültig.",
		androidText: "So kommt sie auf den Startbildschirm:",
		chromeSteps: [
			"Tippe oben rechts auf ⋮.",
			"Tippe auf „Zum Startbildschirm hinzufügen“ oder „Installieren und Verknüpfung erstellen“.",
			"Tippe zweimal auf „Installieren“.",
		],
		samsungSteps: [
			"Tippe unten rechts auf ☰.",
			"Tippe auf „Hinzufügen zu“, dann „Startbildschirm“.",
			"Tippe auf „Hinzufügen“.",
		],
		covered:
			"Heißt es, die App sei schon installiert? Dann ist die App von Pi selbst auf diesem Handy im Weg. Entferne ihr Symbol (behalte die Daten, falls Android fragt), installiere diese App und füge Pi danach wieder hinzu.",
		coveredMoved:
			"Heißt es, die App sei schon installiert? Dann ist die App von Pi selbst auf diesem Handy eine alte. Entferne ihr Symbol (behalte die Daten, falls Android fragt), installiere diese App und füge Pi danach wieder hinzu. Oder öffne Pi einmal: Das Handy erneuert ihn innerhalb von ein, zwei Tagen, und dann geht es hier.",
		signedOut: "Diese App ist abgemeldet",
		signedOutText: "Öffne deinen Pi im Browser dieses Handys und melde dich an. Dann öffne diese App noch einmal.",
		signedOutOwn:
			"Öffne deinen Pi im Browser dieses Handys und melde dich an, oder füge die App noch einmal hinzu: „Deine Einstellungen“, „Desktop-Apps“, „Noch einmal hinzufügen“. Steht sie dort nicht, deinstalliere sie hier.",
		used: "Dieser Link wurde schon benutzt oder ist abgelaufen",
		usedText:
			"Mach in deinem Pi einen neuen: „Als App installieren“, oder „Deine Einstellungen“, „Desktop-Apps“, „Noch einmal hinzufügen“.",
		iosText: "So kommt sie auf den Home-Bildschirm:",
		iosSteps: [
			"Tippe auf „Teilen“ (hinter •••, unter iOS 27 hinter ≡ in der Adressleiste), dann auf „Mehr anzeigen“, falls es da ist.",
			"Tippe auf „Zum Home-Bildschirm“. Vielleicht musst du nach unten scrollen.",
			"Lass „Als Web-App öffnen“ an und tippe auf „Hinzufügen“.",
		],
		iosNote: "Öffne sie dort innerhalb eines Tages: Der erste Start meldet sie als dich an.",
	},
} as const;
