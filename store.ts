// The installed apps on the server: one row per app with its one-time link (its secret's hash alone), an app's icon, and
// what a computer ran when it was last seen. It checks no caller.

import {
	arr,
	bool,
	bytes,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	inArray,
	int,
	method,
	NO_TIME,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { matchesHash } from "@earendil-works/pi-roam/v1/server";
import { AppId } from "./own.ts";
import { desktopAppsPlugin } from "./plugin.ts";

/** How an app came to be where it is (`AppRow.state`). */
const AppState = oneOf("installing", "installed", "unsure", "download");
export type AppState = Static<typeof AppState>;

const FIELDS = {
	app: AppId,
	person: PersonId,
	name: str(),
	workspace: WorkspaceId,
	/** The thing it shows, `""` for the place itself. */
	thing: str(),
	system: str<"windows" | "macos">(),
	/** The address's origin it opens. */
	origin: str(),
	/** The connected computer it was put on, `""` for a download and for one no longer connected. */
	machine: str(),
	/** That computer's name then, `""` for a download. */
	computer: str(),
	state: str<AppState>(),
	/** Whether its download was fetched. */
	fetched: bool(),
	/** Until when its link signs in; `NO_TIME` when there is none. */
	linkUntil: EpochMs,
	gone: bool(),
	createdAt: EpochMs,
};

/** An app as it is stored, but for its link's hash, which no reader gets. */
export const StoredApp = obj(FIELDS);
export type StoredApp = Static<typeof StoredApp>;

const Apps = desktopAppsPlugin.table("apps", {
	version: 1,
	columns: { ...FIELDS, hash: str() },
	key: ["app"],
	indexes: { by_person: ["person", "createdAt", "app"] },
});

/** An app's icon, a row per size; `png` as base64: a column holds no bytes. */
const Icons = desktopAppsPlugin.table("icons", {
	version: 1,
	columns: { app: AppId, size: int(), png: str() },
	key: ["app", "size"],
});

/** What a computer ran when it was last asked. */
const Computers = desktopAppsPlugin.table("computers", {
	version: 1,
	columns: { machine: str(), system: str<"windows" | "macos" | "none">() },
	key: ["machine"],
});

const Picture = obj({ size: int(), png: bytes() });

/** A link: its secret's hash and until when it signs in. */
const Link = obj({ hash: str({ min: 1 }), until: EpochMs });

export const AppsStore = desktopAppsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** `ofPerson`: one person's, the oldest first (index `by_person`); `all`: every one, by id (the key). */
		apps: queries(StoredApp, { ofPerson: obj({ person: PersonId }), all: obj({}) }),
		one: method(obj({ app: AppId }), union([StoredApp, nul()])),
		/** Writes app `row` with its icon and, with `link`, its link, in place of what it had. */
		put: method(obj({ row: StoredApp, icon: arr(Picture), link: opt(Link) })),
		icon: method(obj({ app: AppId }), arr(Picture)),
		/** Gives app `app` a new link, the one before invalid from then on; whether the app is there and not gone. */
		link: method(obj({ app: AppId, link: Link }), bool()),
		/** Notes how app `app` stands now; nothing for one removed meanwhile. */
		note: method(obj({ app: AppId, state: opt(AppState), fetched: opt(bool()) })),
		/** The app `secret` signs in now; the link stays. */
		check: method(obj({ app: AppId, secret: str() }), union([StoredApp, nul()])),
		/** The app `secret` signs in now, the link used up by its first match, also one that ran out. */
		redeem: method(obj({ app: AppId, secret: str() }), union([StoredApp, nul()])),
		/** Deletes person `person`'s app `app` with everything of it; the row it was, `null` when they have none such. */
		remove: method(obj({ app: AppId, person: PersonId }), union([StoredApp, nul()])),
		/** Deletes the apps of the persons `persons`. */
		forget: method(obj({ persons: arr(PersonId) })),
		/** What apps `apps` showed was deleted: no link or icon of theirs is needed again. */
		gone: method(obj({ apps: arr(AppId) })),
		/** The computers `machines` are no longer connected. */
		disconnected: method(obj({ machines: arr(str()) })),
		/** What was being installed when the server ended: nobody knows how far it got. */
		interrupted: method(obj({})),
		system: method(obj({ machine: str() }), union([oneOf("windows", "macos", "none"), nul()])),
		noteSystem: method(obj({ machine: str(), system: oneOf("windows", "macos", "none") })),
	},
});

/** Serves `AppsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AppsStore, (_params, self) => {
		const apps = self.table(Apps);
		const icons = self.table(Icons);
		const computers = self.table(Computers);
		const whole = query(Apps).orderBy((r) => r.app, "asc");
		const matching = async (tx: Tx, app: AppId, secret: string) => {
			const row = await tx.get(apps, { app });
			return row !== undefined && row.hash !== "" && matchesHash(secret, row.hash) ? row : undefined;
		};
		return {
			apps: self.queries(
				apps,
				{ map: shown, reads: Object.keys(FIELDS) },
				{
					ofPerson: ({ person }: { person: PersonId }) =>
						query(Apps)
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.createdAt, "asc")
							.orderBy((r) => r.app, "asc"),
					all: (_args: Record<never, never>) => whole,
				},
			),
			one: ({ app }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					return row === undefined ? null : shown(row);
				}, ctx),
			put: ({ row, icon, link }, ctx) =>
				self.tx(async (tx) => {
					tx.put(apps, { ...row, hash: link?.hash ?? "", linkUntil: link?.until ?? NO_TIME });
					for (const { size, png } of icon)
						tx.put(icons, { app: row.app, size, png: Buffer.from(png).toString("base64") });
					return null;
				}, ctx),
			icon: ({ app }, ctx) =>
				self.tx(async (tx) => {
					const pictures: { size: number; png: Uint8Array }[] = [];
					const of = query(Icons)
						.where((r) => eq(r.app, app))
						.orderBy((r) => r.size, "asc");
					for await (const { size, png } of tx.rows(icons, of))
						pictures.push({ size, png: Buffer.from(png, "base64") });
					return pictures;
				}, ctx),
			link: ({ app, link }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					if (row === undefined || row.gone) return false;
					tx.update(apps, { app }, { hash: link.hash, linkUntil: link.until });
					return true;
				}, ctx),
			note: ({ app, ...changed }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(apps, { app })) !== undefined) tx.update(apps, { app }, changed);
					return null;
				}, ctx),
			check: ({ app, secret }, ctx) =>
				self.tx(async (tx) => {
					const row = await matching(tx, app, secret);
					return row !== undefined && epochNow() < row.linkUntil ? shown(row) : null;
				}, ctx),
			redeem: ({ app, secret }, ctx) =>
				// Read and used up in one transaction: two starts of one link sign in once.
				self.tx(async (tx) => {
					const row = await matching(tx, app, secret);
					if (row === undefined) return null;
					tx.update(apps, { app }, { hash: "", linkUntil: NO_TIME });
					return epochNow() < row.linkUntil ? shown(row) : null;
				}, ctx),
			remove: ({ app, person }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					if (row === undefined || row.person !== person) return null;
					tx.delete(apps, { app });
					tx.deleteWhere(icons, (r) => eq(r.app, app));
					return shown(row);
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					const theirs: AppId[] = [];
					for (const person of persons) {
						for await (const { app } of tx.rows(
							apps,
							query(Apps)
								.where((r) => eq(r.person, person))
								.orderBy((r) => r.createdAt, "asc")
								.orderBy((r) => r.app, "asc"),
						))
							theirs.push(app);
					}
					for (const app of theirs) tx.delete(apps, { app });
					if (theirs.length > 0) tx.deleteWhere(icons, (r) => inArray(r.app, theirs));
					return null;
				}, ctx),
			gone: ({ apps: ids }, ctx) =>
				self.tx(async (tx) => {
					for (const app of ids) {
						if ((await tx.get(apps, { app })) !== undefined)
							tx.update(apps, { app }, { gone: true, hash: "", linkUntil: NO_TIME });
					}
					if (ids.length > 0) tx.deleteWhere(icons, (r) => inArray(r.app, ids));
					return null;
				}, ctx),
			disconnected: ({ machines }, ctx) =>
				self.tx(async (tx) => {
					const theirs: AppId[] = [];
					for await (const { app, machine } of tx.rows(apps, whole))
						if (machines.includes(machine)) theirs.push(app);
					for (const app of theirs) tx.update(apps, { app }, { machine: "" });
					if (machines.length > 0) tx.deleteWhere(computers, (r) => inArray(r.machine, machines));
					return null;
				}, ctx),
			interrupted: (_args, ctx) =>
				self.tx(async (tx) => {
					const theirs: AppId[] = [];
					for await (const { app, state } of tx.rows(apps, whole)) if (state === "installing") theirs.push(app);
					for (const app of theirs) tx.update(apps, { app }, { state: "unsure" });
					return null;
				}, ctx),
			system: ({ machine }, ctx) =>
				self.tx(async (tx) => (await tx.get(computers, { machine }))?.system ?? null, ctx),
			noteSystem: ({ machine, system }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(computers, { machine }))?.system !== system) tx.put(computers, { machine, system });
					return null;
				}, ctx),
		};
	});
}

function shown({ hash: _hash, ...row }: StoredApp & { readonly hash?: string }): StoredApp {
	return row;
}
