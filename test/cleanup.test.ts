// What goes with what an app shows, with its computer and with time, and what a restart leaves.

import assert from "node:assert/strict";
import { appendFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it, type TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { lookAround } from "../cleanup.ts";
import type { AppId } from "../own.ts";
import { AppsStore } from "../store.ts";
import {
	ICON,
	listed,
	makeComputer,
	makeDocument,
	makeHome,
	mine,
	pluginCopy,
	redeem,
	refusedWith,
	request,
	startIn,
	type World,
	whoIs,
	world,
} from "./world.ts";

let w: World;
let plugin: string;

before(async () => {
	plugin = await pluginCopy();
});
beforeEach(async () => {
	w = await world(plugin);
});
afterEach(async () => {
	const { errors } = w.server;
	await w.close();
	assert.deepEqual(errors, []);
});
after(() => rm(plugin, { recursive: true, force: true }));

const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => w.server.host.root(fn, context);

/** An app on a Mac whose command was fetched, and its start's token; without `fetched`, one whose command waits. */
async function macApp(name: string, thing?: string, workspace = w.home, fetched = true) {
	const args = { workspace, name, icon: ICON, system: "macos" as const, ...(thing && { thing: thing as never }) };
	const handed = await mine(w, w.me, (apps, ctx) => apps.download(args, ctx));
	assert.ok(handed.kind === "macos");
	return { app: handed.app, token: fetched ? startIn(await scriptOf(handed.command))! : "" };
}
const scriptOf = async (command: string) => (await request(w, new URL(/'([^']+)'/.exec(command)![1]!).pathname)).text();
const rowOf = async (app: AppId) => (await listed(w, w.me)).find((row) => row.app === app);
const iconOf = (app: AppId) => asServer(async (ctx) => (await ctx.get(AppsStore, {})).icon({ app }, ctx));

it("an app of a deleted thing or place ends: its sign-in, its link and its icon; the row stays to be removed", async () => {
	const thing = await makeDocument(w, w.home, "Going");
	const { home: place } = await makeHome(w.server);
	const used = await macApp("Used", thing);
	const unused = await macApp("Unused", thing);
	const ofPlace = await macApp("Place", undefined, place);
	const kept = await macApp("Kept");
	const signIns = await Promise.all([used, ofPlace, kept].map(async ({ token }) => (await redeem(w, token)).token!));
	await asServer(async (ctx) => {
		await (await ctx.get(Things, {})).remove({ thing }, ctx);
		await withTicks(await ctx.get(Workspace, { workspace: w.pi }), "move")!.removeWorkspace(
			{ workspace: place },
			ctx,
		);
	});
	await asServer(lookAround);
	for (const { app } of [used, unused, ofPlace]) {
		assert.equal((await rowOf(app))!.gone, true);
		assert.deepEqual(await iconOf(app), []);
		await refusedWith(
			mine(w, w.me, (apps, ctx) => apps.renew({ app }, ctx)),
			"targetGone",
		);
	}
	assert.equal((await redeem(w, unused.token)).status, 403);
	assert.deepEqual([await whoIs(w, signIns[0]!), await whoIs(w, signIns[1]!)], [null, null]);
	assert.equal((await rowOf(kept.app))!.gone, false);
	assert.ok(await whoIs(w, signIns[2]!));
	await mine(w, w.me, (apps, ctx) => apps.remove({ app: used.app }, ctx));
	assert.equal(await rowOf(used.app), undefined);
});

it("an app of an archived place stays: it can come back", async () => {
	const { home: place } = await makeHome(w.server);
	const { app, token } = await macApp("Archived", undefined, place);
	const signIn = (await redeem(w, token)).token!;
	const archive = (archived: boolean) =>
		asServer(async (ctx) => {
			await withTicks(await ctx.get(Workspace, { workspace: w.pi }), "move")!.archiveWorkspace(
				{ workspace: place, archived },
				ctx,
			);
		});
	await archive(true);
	await asServer(lookAround);
	assert.equal((await rowOf(app))!.gone, false);
	await refusedWith(
		mine(w, w.me, (apps, ctx) => apps.renew({ app }, ctx)),
		"noTarget",
	);
	await archive(false);
	assert.ok(await whoIs(w, signIn));
	assert.ok(await mine(w, w.me, (apps, ctx) => apps.renew({ app }, ctx)));
});

it("an app on a computer that is no longer connected is signed in anew by a download of the same app", async () => {
	const { machine } = await makeComputer(w, w.home, "Left Mac", "macos-15");
	const args = { workspace: w.home, name: "x", icon: ICON, machine };
	const installed = await mine(w, w.me, (apps, ctx) => apps.install(args, ctx));
	assert.ok(installed.kind === "installed");
	const { app } = installed;
	await asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: machine }, ctx));
	await asServer(lookAround);
	const row = (await rowOf(app))!;
	assert.deepEqual([row.computer, row.connected, row.gone], ["Left Mac", false, false]);
	const handed = await mine(w, w.me, (apps, ctx) => apps.renew({ app }, ctx));
	assert.ok(handed.kind === "macos");
	assert.equal(handed.app, app);
	assert.deepEqual(await mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "there" });
});

it("a download nobody fetched goes after a day; one never opened in time loses its icon; an opened one keeps it", async (t: TestContext) => {
	const never = await macApp("Never fetched", undefined, w.home, false);
	const late = await macApp("Never opened");
	const opened = await macApp("Opened");
	const twice = await macApp("Handed out again");
	await redeem(w, opened.token);
	await asServer(lookAround);
	assert.ok(await rowOf(never.app));
	assert.equal((await iconOf(late.app)).length, 6);
	const now = Date.now();
	t.mock.method(Date, "now", () => now + 25 * 60 * 60_000);
	const next = await mine(w, w.me, (apps, ctx) => apps.renew({ app: twice.app }, ctx));
	await asServer(lookAround);
	assert.ok(
		next.kind === "macos" && startIn(await scriptOf(next.command)),
		"handed out again just now, it waits once more",
	);
	const rows = await listed(w, w.me);
	assert.deepEqual(rows.map(({ name, renewable }) => `${name}: ${renewable}`).sort(), [
		"Handed out again: true",
		"Never opened: false",
		"Opened: true",
	]);
	assert.deepEqual(await iconOf(late.app), []);
	assert.equal((await iconOf(opened.app)).length, 6);
	await refusedWith(
		mine(w, w.me, (apps, ctx) => apps.renew({ app: late.app }, ctx)),
		"neverOpened",
	);
	// Signed out and handed out again, but not opened in time: it is on a computer all the same.
	const again = await mine(w, w.me, (apps, ctx) => apps.renew({ app: opened.app }, ctx));
	assert.ok(again.kind === "macos" && startIn(await scriptOf(again.command)));
	t.mock.method(Date, "now", () => now + 60 * 60 * 60_000);
	await asServer(lookAround);
	assert.equal((await iconOf(opened.app)).length, 6);
});

it("a restart keeps the apps, their links and sign-ins; an install it cut off is said to be unsure", async () => {
	const { app, token } = await macApp("Stays");
	const other = await macApp("Signed in");
	const signIn = (await redeem(w, other.token)).token!;
	const cut = await macApp("Cut off");
	await asServer(async (ctx) => (await ctx.get(AppsStore, {})).note({ app: cut.app, state: "installing" }, ctx));
	const server = await w.server.restart(context);
	w = { ...w, server, close: () => server.close(context) };
	const rows = await listed(w, w.me, (rows) => rows.some((row) => row.state === "unsure"));
	assert.deepEqual(rows.map(({ name, state }) => `${name}: ${state}`).sort(), [
		"Cut off: unsure",
		"Signed in: download",
		"Stays: download",
	]);
	assert.equal((await redeem(w, token)).status, 200);
	assert.ok(await whoIs(w, signIn));
	assert.equal((await rowOf(app))!.opensUntil, 0);
});

it("an apply of the plugin while a list is open keeps the list", async () => {
	const { app } = await macApp("Over an apply");
	await mine(w, w.me, async (apps, ctx) => {
		await until(apps.apps, ({ rows }) => rows.length === 1, ctx);
		await appendFile(join(plugin, "store.ts"), "\n// Changed.\n");
		await until(w.server.plugins, ({ dirty }) => dirty.length > 0, ctx);
		assert.equal((await w.server.apply(context)).stopped, undefined);
		await until(apps.apps, ({ rows }) => rows.length === 1 && rows[0]!.app === app, ctx);
		await apps.remove({ app }, ctx);
		await until(apps.apps, ({ rows }) => rows.length === 0, ctx);
	});
});
