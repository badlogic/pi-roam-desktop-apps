// What the plugin's own facets share: a person's apps, and what the page asks of the server about them.

import {
	arr,
	bool,
	bytes,
	EpochMs,
	int,
	listOf,
	lit,
	MessageSchema,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { AppId as AppIdOf } from "./app-file.ts";
import { desktopAppsPlugin } from "./plugin.ts";

/** An app's id. */
export type AppId = AppIdOf;
export const AppId = str<AppId>();

const Key = str({ max: 100 });

/** An app's id as a page names one. */
const AskedApp = str<AppId>({ min: 10, max: 32, pattern: "^[a-z0-9]+$" });

/** The systems an app installs on. */
export const AppSystem = oneOf("windows", "macos");
export type AppSystem = Static<typeof AppSystem>;

/** The phones: "phone" until one opened its link, which says what it is. */
export const PhoneSystem = oneOf("phone", "ios", "android");
export type PhoneSystem = Static<typeof PhoneSystem>;

/** Whether an app on `system` is a phone's. */
export const isPhone = (system: AppSystem | PhoneSystem): system is PhoneSystem =>
	system !== "windows" && system !== "macos";

/** What becomes an app: what it shows, its name, and its icon's PNGs in the order of `ICON_SIZES`. */
const NEW_APP = {
	workspace: WorkspaceId,
	thing: opt(ThingId),
	// The server words what is wrong with one: the bounds here only keep out what is no name or picture at all.
	name: str({ max: 1000 }),
	icon: arr(bytes({ max: 900_000 }), { max: 6 }),
};

/**
 * An app as its person's list shows it. `state`: being installed now; installed on a connected computer; installed there
 * for all we know (the connection ended meanwhile); or handed out as a download. `opensUntil`: until when its first start
 * signs it in, 0 once that was used. `lastUsedAt`: when its sign-in was last used, `null` while it has none. `gone`: what
 * it showed was deleted. A phone's app is a download too, or `shared`: opened there with the sign-in its browser has.
 */
export const AppRow = obj({
	app: AppId,
	name: str(),
	workspace: WorkspaceId,
	thing: union([ThingId, nul()]),
	system: union([AppSystem, PhoneSystem]),
	/** The connected computer it is on, by name; `null` for a download. */
	computer: union([str(), nul()]),
	/** Whether that computer is still connected to the Pi. */
	connected: bool(),
	state: oneOf("installing", "installed", "unsure", "download", "shared"),
	fetched: bool(),
	opensUntil: EpochMs,
	/** Whether it ever signed in. */
	opened: bool(),
	lastUsedAt: union([EpochMs, nul()]),
	gone: bool(),
	/** Whether it can get a new sign-in: not once its icon was thrown away. */
	renewable: bool(),
	createdAt: EpochMs,
});
export type AppRow = Static<typeof AppRow>;

/**
 * Who else could be the installer by reading an app's files on a computer: nobody, the person's own agents alone, other
 * people (`names` those the person sees at the place, `more` how many besides), or nobody knows. `key` stands for these
 * very people: an install that others could read is done only with it, so nobody installs without having been told.
 */
export const Users = obj({
	who: oneOf("nobody", "agents", "others", "unknown"),
	names: arr(str()),
	more: int(),
	key: str(),
});
export type Users = Static<typeof Users>;

const Installed = obj({ kind: lit("installed"), app: AppId, computer: str() });
const WindowsFile = obj({ kind: lit("windows"), app: AppId, url: str() });
const MacCommand = obj({ kind: lit("macos"), app: AppId, command: str() });

/** `url` puts it on the phone that opens it, once; `second` is the same at another host name of this Pi. */
const PhoneLink = obj({ kind: lit("phone"), app: AppId, url: str(), second: opt(str()) });
export type PhoneLink = Static<typeof PhoneLink>;

/** How an app reaches a computer that isn't connected, or a phone: a file to download, a command to type, a link. */
export const HandedOut = union([WindowsFile, MacCommand, PhoneLink]);
export type HandedOut = Static<typeof HandedOut>;

/**
 * What an install answers: the app is on its computer, or handed out. Or it is not made yet (`asks`): others get at the
 * files of that computer, and the person has to say that they know.
 */
export const Handed = union([
	Installed,
	WindowsFile,
	MacCommand,
	PhoneLink,
	obj({ kind: lit("asks"), computer: str(), users: Users }),
]);
export type Handed = Static<typeof Handed>;

/** An app that is on its computer, or on its way there. */
export type HandedApp = Exclude<Handed, { readonly kind: "asks" }>;

/**
 * The caller's own installed apps, for people alone: a session's agents and the server are refused.
 *
 * - `computer` answers what a connected computer runs, for one the caller may use there: looked at now, else as it was
 *   the last time (`online: false`); `null` where nobody knows. For one that is on, `users` says who else gets at its
 *   files.
 * - `reach` says whether an app on a computer that is not the Pi's own can open this Pi, from the page's address.
 * - `install` puts an app on a connected computer (`knowing`: the `key` of the others the person was told of; without
 *   it an install on a computer others use only answers `asks`, as does `renew` there), `download` hands one out for any other, `renew` gives an app a new
 *   first start the way it came: the same app, in its own place.
 * - `remove` ends an app's sign-in and takes it off its computer: `icon` says whether it may still be there, `why` not
 *   gone.
 */
export const MyDesktopApps = desktopAppsPlugin.remote("mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { apps: listOf(AppRow) },
	methods: {
		computer: method(
			obj({ workspace: WorkspaceId, machine: MachineId }),
			obj({ system: union([oneOf("windows", "macos", "none"), nul()]), online: bool(), users: opt(Users) }),
		),
		reach: method(obj({}), obj({ others: bool() })),
		install: method(obj({ ...NEW_APP, machine: MachineId, knowing: opt(Key) }), Handed),
		download: method(obj({ ...NEW_APP, system: union([AppSystem, lit("phone")]) }), HandedOut),
		renew: method(obj({ app: AskedApp, knowing: opt(Key) }), Handed),
		remove: method(obj({ app: AskedApp }), obj({ icon: oneOf("gone", "there"), why: opt(MessageSchema) })),
	},
});

/** The routes a download is fetched at: below them the app's id, or its id and secret. */
export const WINDOWS_PATH = desktopAppsPlugin.route("windows");
export const MAC_PATH = desktopAppsPlugin.route("mac");

/** The page that puts an app on a phone, and below it what that page and the app ask. */
export const PHONE_PATH = desktopAppsPlugin.route("phone");
