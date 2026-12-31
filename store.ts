// The installed apps on the server: one row per app with its one-time link (its secret's hash alone), an app's icon, and
// what a computer ran when it was last seen. It checks no caller.

import {
	arr,
	bool,
	bytes,
	type Context,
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
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { hashToken, matchesHash } from "@earendil-works/pi-roam/v1/server";
import { AppId } from "./own.ts";
import { desktopAppsPlugin } from "./plugin.ts";

/** How an app came to be where it is (`AppRow.state`). */
const AppState = oneOf("installing", "installed", "unsure", "download", "shared");
export type AppState = Static<typeof AppState>;

const FIELDS = {
	app: AppId,
	person: PersonId,
	name: str(),
	workspace: WorkspaceId,
	/** The thing it shows, `""` for the place itself. */
	thing: str(),
	system: str<"windows" | "macos" | "phone" | "ios" | "android">(),
	/** The address's origin it opens. */
	origin: str(),
	/** The connected computer it was put on, `""` for a download and for one no longer connected. */
	machine: str(),
	/** That computer's name then, `""` for a download. */
	computer: str(),
	state: str<AppState>(),
	/** Whether its download was fetched. */
	fetched: bool(),
	/** When its link was made and until when it signs in; `NO_TIME` when there is none. */
	linkMadeAt: EpochMs,
	linkUntil: EpochMs,
	/** When it was handed out last, and until when its command can be fetched; `NO_TIME` when it wasn't or can't. */
	handedAt: EpochMs,
	keyUntil: EpochMs,
	/** Whether it ever signed in. */
	opened: bool(),
	gone: bool(),
	/** Whether its icon was thrown away: it can't be made again. */
	bare: bool(),
	createdAt: EpochMs,
};

/** An app as it is stored, but for the hashes of its link and its key, which no reader gets. */
export const StoredApp = obj(FIELDS);
export type StoredApp = Static<typeof StoredApp>;

const Apps = desktopAppsPlugin.table("apps", {
	version: 1,
	columns: { ...FIELDS, hash: str(), keyHash: str() },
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

/** A link or a key: its secret's hash, when it was made and until when it is good. */
const Secret = obj({ hash: str({ min: 1 }), madeAt: EpochMs, until: EpochMs });

/** The most apps a person has: each keeps an icon here, and anyone may make them. */
export const APPS_MAX = 100;

export const AppsStore = desktopAppsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** `ofPerson`: one person's, the oldest first (index `by_person`); `all`: every one, by id (the key). */
		apps: queries(StoredApp, { ofPerson: obj({ person: PersonId }), all: obj({}) }),
		one: method(obj({ app: AppId }), union([StoredApp, nul()])),
		/** Adds app `row` with its icon and, with `link`, its link; `false` when its person has as many as they may. */
		add: method(obj({ row: StoredApp, icon: arr(Picture), link: opt(Secret) }), bool()),
		icon: method(obj({ app: AppId }), arr(Picture)),
		/** Gives app `app` a new link at `origin`, the one before invalid from then on; whether the app is there still. */
		link: method(obj({ app: AppId, link: Secret, origin: str() }), bool()),
		/** Notes that app `app` was handed out at `at` for `origin`, with `key` the one its command is fetched by. */
		hand: method(obj({ app: AppId, at: EpochMs, origin: str(), key: opt(Secret) }), bool()),
		/** Notes how app `app` stands now; nothing for one removed meanwhile. */
		note: method(obj({ app: AppId, state: AppState })),
		/** The app whose command `secret` fetches now; the key stays. */
		keyed: method(obj({ app: AppId, secret: str() }), union([StoredApp, nul()])),
		/** The app whose link's secret is `secret` now; the link stays. */
		linked: method(obj({ app: AppId, secret: str() }), union([StoredApp, nul()])),
		/** What only a holder of app `app`'s link can say of `nonce` (`phone.ts`); `null` without a link. */
		proof: method(obj({ app: AppId, nonce: str() }), union([str(), nul()])),
		/** Notes that app `app` opened with its browser's sign-in: its own link is not needed any more. */
		shared: method(obj({ app: AppId })),
		/** `link`, with app `app` fetched: with `secret` only while that is its key, which is used up by it. */
		fetched: method(
			obj({ app: AppId, secret: opt(str()), link: Secret, origin: str(), system: opt(oneOf("ios", "android")) }),
			bool(),
		),
		/** The app `secret` signs in now, the link used up by its first match, also one that ran out. */
		redeem: method(obj({ app: AppId, secret: str() }), union([StoredApp, nul()])),
		/** Deletes person `person`'s app `app` with everything of it; the row it was, `null` when they have none such. */
		remove: method(obj({ app: AppId, person: PersonId }), union([StoredApp, nul()])),
		/** Deletes the apps of the persons `persons`. */
		forget: method(obj({ persons: arr(PersonId) })),
		/** What apps `apps` showed was deleted: no link or icon of theirs is needed again. */
		gone: method(obj({ apps: arr(AppId) })),
		/** The icons of apps `apps` are not kept any longer. */
		bare: method(obj({ apps: arr(AppId) })),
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
		const isGood = (secret: string, hash: string) => hash !== "" && matchesHash(secret, hash);
		const isKeyed = (row: { keyHash: string; keyUntil: EpochMs }, secret: string) =>
			isGood(secret, row.keyHash) && epochNow() < row.keyUntil;
		const change = (app: AppId, columns: Partial<StoredApp & { hash: string; keyHash: string }>, ctx: Context) =>
			self.tx(async (tx) => {
				const row = await tx.get(apps, { app });
				if (row === undefined || row.gone) return false;
				tx.update(apps, { app }, columns);
				return true;
			}, ctx);
		const withoutIcons = (ids: readonly AppId[], ctx: Context) =>
			self.tx(async (tx) => {
				if (ids.length > 0) tx.deleteWhere(icons, (r) => inArray(r.app, ids));
			}, ctx);
		return {
			apps: self.queries(
				apps,
				{ map: shown, reads: Object.keys(FIELDS) },
				{
					ofPerson: ({ person }: { person: PersonId }) => ofPerson(person),
					all: (_args: Record<never, never>) => whole,
				},
			),
			one: ({ app }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					return row === undefined ? null : shown(row);
				}, ctx),
			add: ({ row, icon, link }, ctx) =>
				self.tx(async (tx) => {
					let count = 0;
					for await (const _app of tx.rows(apps, ofPerson(row.person))) count++;
					if (count >= APPS_MAX) return false;
					const { hash = "", madeAt = NO_TIME, until = NO_TIME } = link ?? {};
					tx.put(apps, { ...row, hash, linkMadeAt: madeAt, linkUntil: until, keyHash: "" });
					for (const { size, png } of icon) {
						tx.put(icons, { app: row.app, size, png: Buffer.from(png).toString("base64") });
					}
					return true;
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
			link: ({ app, link, origin }, ctx) => change(app, { ...linked(link), origin }, ctx),
			hand: ({ app, at, origin, key }, ctx) =>
				change(app, { handedAt: at, origin, keyHash: key?.hash ?? "", keyUntil: key?.until ?? NO_TIME }, ctx),
			note: async ({ app, state }, ctx) => {
				await change(app, { state }, ctx);
				return null;
			},
			keyed: ({ app, secret }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					return row !== undefined && isKeyed(row, secret) ? shown(row) : null;
				}, ctx),
			linked: ({ app, secret }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					const isLinked = row !== undefined && isGood(secret, row.hash) && epochNow() < row.linkUntil;
					return isLinked ? shown(row) : null;
				}, ctx),
			proof: ({ app, nonce }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					return row === undefined || row.hash === "" ? null : hashToken(`${nonce}.${row.hash}`);
				}, ctx),
			shared: async ({ app }, ctx) => {
				await change(app, { ...linked(undefined), state: "shared", opened: true }, ctx);
				return null;
			},
			fetched: ({ app, secret, link, origin, system }, ctx) =>
				// Looked at again as it is used up: two fetches at once get one file.
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					if (row === undefined || row.gone) return false;
					if (secret !== undefined && !isKeyed(row, secret)) return false;
					tx.update(
						apps,
						{ app },
						{
							...{ ...linked(link), origin, fetched: true, keyHash: "", keyUntil: NO_TIME },
							...(system && { system }),
						},
					);
					return true;
				}, ctx),
			redeem: ({ app, secret }, ctx) =>
				// Read and used up in one transaction: two starts of one link sign in once.
				self.tx(async (tx) => {
					const row = await tx.get(apps, { app });
					if (row === undefined || !isGood(secret, row.hash)) return null;
					const isInTime = epochNow() < row.linkUntil;
					const opened = row.opened || isInTime;
					tx.update(apps, { app }, { hash: "", linkMadeAt: NO_TIME, linkUntil: NO_TIME, opened });
					return isInTime ? shown(row) : null;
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
						for await (const { app } of tx.rows(apps, ofPerson(person))) theirs.push(app);
					}
					for (const app of theirs) tx.delete(apps, { app });
					if (theirs.length > 0) tx.deleteWhere(icons, (r) => inArray(r.app, theirs));
					return null;
				}, ctx),
			gone: async ({ apps: ids }, ctx) => {
				const ended = { gone: true, bare: true, ...linked(undefined), keyHash: "", keyUntil: NO_TIME };
				for (const app of ids) await change(app, ended, ctx);
				await withoutIcons(ids, ctx);
				return null;
			},
			bare: async ({ apps: ids }, ctx) => {
				for (const app of ids) await change(app, { bare: true }, ctx);
				await withoutIcons(ids, ctx);
				return null;
			},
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

/** One person's apps, the oldest first (index `by_person`). */
function ofPerson(person: PersonId) {
	return query(Apps)
		.where((r) => eq(r.person, person))
		.orderBy((r) => r.createdAt, "asc")
		.orderBy((r) => r.app, "asc");
}

/** The columns of a new link; without one, of none. */
function linked(link: Static<typeof Secret> | undefined) {
	return { hash: link?.hash ?? "", linkMadeAt: link?.madeAt ?? NO_TIME, linkUntil: link?.until ?? NO_TIME };
}

type Hashes = { readonly hash?: string; readonly keyHash?: string };

function shown({ hash: _hash, keyHash: _key, ...row }: StoredApp & Hashes): StoredApp {
	return row;
}
