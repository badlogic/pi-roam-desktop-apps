// A store that an earlier version wrote, opened with today's code. The definitions here are that version's, as they were:
// they never change.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	Server as address,
	bool,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type EpochMs,
	type Facet,
	type Host,
	int,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, hashToken, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import type { AppId } from "../own.ts";
import { desktopAppsPlugin } from "../plugin.ts";
import { AppsStore, serveStore } from "../store.ts";

/** The tables of the first release (0.1.0). */
const COLUMNS = {
	...{ app: str(), person: str(), name: str(), workspace: str(), thing: str(), system: str(), origin: str() },
	...{ machine: str(), computer: str(), state: str(), fetched: bool(), linkMadeAt: int(), linkUntil: int() },
	...{ handedAt: int(), keyUntil: int(), opened: bool(), gone: bool(), bare: bool(), createdAt: int() },
	...{ hash: str(), keyHash: str() },
};
const Row = obj(COLUMNS);
const OldApps = desktopAppsPlugin.table("apps", {
	version: 1,
	columns: COLUMNS,
	key: ["app"],
	indexes: { by_person: ["person", "createdAt", "app"] },
});
const OldIcons = desktopAppsPlugin.table("icons", {
	version: 1,
	columns: { app: str(), size: int(), png: str() },
	key: ["app", "size"],
});
const OldStore = desktopAppsPlugin.local("store", { version: 1, params: {}, members: { put: method(Row) } });
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const [apps, icons] = [self.table(OldApps), self.table(OldIcons)];
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(apps, row);
					tx.put(icons, { app: row.app, size: 256, png: "iVBO" });
					return null;
				}, ctx),
		};
	});
});

const LATER = Date.now() + 60 * 60_000;
const ROW = {
	...{
		person: "ann",
		workspace: "home",
		thing: "budget",
		origin: "https://pi.example.test",
		machine: "",
		computer: "",
	},
	...{ state: "download", fetched: true, linkMadeAt: 0, linkUntil: 0, handedAt: 5, keyUntil: 0, opened: false },
	...{ gone: false, bare: false, createdAt: 1, hash: "", keyHash: "" },
};
const ROWS = [
	{
		...ROW,
		app: "desktoppcapp",
		name: "On a PC",
		system: "windows",
		machine: "m",
		computer: "Desk",
		state: "installed",
		opened: true,
	},
	{
		...ROW,
		app: "waitinglink1",
		name: "A file",
		system: "windows",
		createdAt: 2,
		linkMadeAt: 2,
		linkUntil: LATER,
		hash: hashToken("start"),
	},
	{
		...ROW,
		app: "waitingkey12",
		name: "A command",
		system: "macos",
		createdAt: 3,
		fetched: false,
		keyUntil: LATER,
		keyHash: hashToken("key"),
	},
	{ ...ROW, app: "goneandbare1", name: "Gone", system: "macos", thing: "", createdAt: 4, gone: true, bare: true },
];

it("the first release's apps, links and icons are all there, and work on", async () => {
	const folder = await mkdtemp(join(tmpdir(), "desktop-apps-store-"));
	const path = join(folder, "store.db");
	try {
		await on(path, oldFacet, async (host) => {
			const store = await host.get(OldStore, {}, context);
			for (const row of ROWS) await store.put(row, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(AppsStore, {}, context);
				const page = await store.apps.ofPerson.page({ person: "ann" as never }, 10, context);
				assert.deepEqual(
					page.items,
					ROWS.map(({ hash: _hash, keyHash: _keyHash, ...row }) => row),
				);
				const app = (at: number) => ROWS[at]!.app as AppId;
				assert.equal((await store.icon({ app: app(0) }, context)).length, 1);
				assert.equal((await store.keyed({ app: app(2), secret: "key" }, context))?.name, "A command");
				assert.equal((await store.redeem({ app: app(1), secret: "start" }, context))?.name, "A file");
				assert.equal(await store.redeem({ app: app(1), secret: "start" }, context), null);
				const until = LATER as EpochMs;
				const link = { hash: "h", madeAt: until, until };
				assert.equal(await store.fetched({ app: app(2), secret: "key", link, system: "ios" }, context), true);
				assert.equal(
					(await store.one({ app: app(2) }, context))?.system,
					"ios",
					"the new kind of app fits the old table",
				);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: address(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "desktop-apps", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
