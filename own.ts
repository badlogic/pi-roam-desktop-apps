// What the plugin's own facets share: a person's apps, and what the page asks of the server about them.

import {
	arr,
	bool,
	bytes,
	EpochMs,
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

/** An app's id as a page names one. */
const AskedApp = str<AppId>({ min: 10, max: 32, pattern: "^[a-z0-9]+$" });

/** The systems an app installs on. */
export const AppSystem = oneOf("windows", "macos");
export type AppSystem = Static<typeof AppSystem>;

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
 * it showed was deleted.
 */
export const AppRow = obj({
	app: AppId,
	name: str(),
	workspace: WorkspaceId,
	thing: union([ThingId, nul()]),
	system: AppSystem,
	/** The connected computer it is on, by name; `null` for a download. */
	computer: union([str(), nul()]),
	/** Whether that computer is still connected to the Pi. */
	connected: bool(),
	state: oneOf("installing", "installed", "unsure", "download"),
	fetched: bool(),
	opensUntil: EpochMs,
	lastUsedAt: union([EpochMs, nul()]),
	gone: bool(),
	createdAt: EpochMs,
});
export type AppRow = Static<typeof AppRow>;

/** How an app reaches a computer: put there, a file to download, or a command to type. */
export const Handed = union([
	obj({ kind: lit("installed"), app: AppId, computer: str() }),
	obj({ kind: lit("windows"), app: AppId, url: str() }),
	obj({ kind: lit("macos"), app: AppId, command: str() }),
]);
export type Handed = Static<typeof Handed>;

/**
 * The caller's own installed apps, for people alone: a session's agents and the server are refused.
 *
 * - `computer` answers what a connected computer runs, for one the caller may use there: looked at now, else as it was
 *   the last time (`online: false`); `null` where nobody knows.
 * - `reach` says whether an app on a computer that is not the Pi's own can open this Pi, from the page's address.
 * - `install` puts an app on a connected computer, `download` hands one out for any other (in place of `instead`, one
 *   handed out before that nobody fetched), `renew` gives one that is signed out a new sign-in the way it came.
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
			obj({ system: union([oneOf("windows", "macos", "none"), nul()]), online: bool() }),
		),
		reach: method(obj({}), obj({ others: bool() })),
		install: method(obj({ ...NEW_APP, machine: MachineId }), Handed),
		download: method(obj({ ...NEW_APP, system: AppSystem, instead: opt(AskedApp) }), Handed),
		renew: method(obj({ app: AskedApp }), Handed),
		remove: method(obj({ app: AskedApp }), obj({ icon: oneOf("gone", "there"), why: opt(MessageSchema) })),
	},
});

/** The routes a download is fetched at: below them the app's id, or its id and secret. */
export const WINDOWS_PATH = desktopAppsPlugin.route("windows");
export const MAC_PATH = desktopAppsPlugin.route("mac");
