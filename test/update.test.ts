// An update of the plugin in a running Pi that has apps: what the version before wrote and signed in goes on, through a
// restart, and through an apply while the list and an app are open. That version is a folder with its files:
//
//   git archive --prefix before/ <commit> | tar x -C /tmp; ln -s "$PWD/node_modules" /tmp/before/node_modules
//   DESKTOP_APPS_BEFORE=/tmp/before npm test   (or this file alone)

import assert from "node:assert/strict";
import { cp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, until } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, type PagePerson } from "@earendil-works/pi-roam/v1/testing";
import type { AppId, MyDesktopApps } from "../own.ts";
import { type PageWorld, pageWorld, says, shot, shown } from "./page-world.ts";
import {
	ICON,
	listed,
	makeComputer,
	makeDocument,
	mineSignedIn,
	pluginCopy,
	redeem,
	request,
	startIn,
	startOf,
	sure,
	type World,
	whoIs,
	world,
} from "./world.ts";

const BEFORE = process.env.DESKTOP_APPS_BEFORE;
const only = { skip: BEFORE === undefined ? "no DESKTOP_APPS_BEFORE" : false, timeout: 120_000 };

let folder: string | undefined;
let open: { close(): Promise<void> } | undefined;
afterEach(async () => {
	await open?.close();
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
	open = folder = undefined;
});

/** Today's files in place of the older ones in `plugin`, as an update puts them there. */
async function updated(plugin: string): Promise<void> {
	const now = await pluginCopy();
	for (const name of await readdir(plugin)) if (/\.(tsx?|css|json)$/.test(name)) await rm(join(plugin, name));
	await cp(now, plugin, { recursive: true });
	await rm(now, { recursive: true });
}

/** What someone has before the update: apps on a PC, one signed in and one never opened, a file and a command. */
async function before(w: Pick<World, "server" | "home" | "me">) {
	// The older version's own contract: a page of it speaks no other.
	const { MyDesktopApps: contract } = (await import(pathToFileURL(join(BEFORE!, "own.ts")).href)) as {
		readonly MyDesktopApps: typeof MyDesktopApps;
	};
	const old = <T>(call: (apps: Parameters<Parameters<typeof mineSignedIn<T>>[2]>[0], ctx: never) => Promise<T>) =>
		w.server.host.root(async (ctx) => call(await ctx.get(contract, {}), ctx as never), context, {
			principal: w.me,
		}) as Promise<T>;
	const { machine, folder } = await makeComputer(w, w.home, "Desk PC", "windows");
	const thing = await makeDocument(w, w.home, "Budget");
	const args = { workspace: w.home, thing: thing as never, icon: ICON };
	const install = async (name: string) => {
		const { app } = await sure((knowing) =>
			old((apps, ctx) => apps.install({ ...args, name, machine, ...(knowing && { knowing }) }, ctx)),
		);
		const json = await readFile(join(folder, "Pi Apps/apps", app, "app.json"), "utf8");
		return { app, start: startOf((JSON.parse(json) as { start: string }).start).token };
	};
	const [used, unopened] = [await install("Signed in"), await install("Never opened")];
	const { token } = await redeem(w, used.start);
	const mac = await old((apps, ctx) => apps.download({ ...args, name: "A command", system: "macos" }, ctx));
	assert.ok(mac.kind === "macos");
	return {
		folder,
		thing,
		used: { ...used, token: token! },
		unopened,
		command: /mac\/([^']+)'/.exec(mac.command)![1]!,
	};
}

/** That all of it goes on under today's code. */
async function goesOn(w: Pick<World, "server" | "home" | "me">, had: Awaited<ReturnType<typeof before>>) {
	const rows = await listed(
		w,
		w.me,
		(rows) => rows.length === 3 && rows.every((row) => row.connected || row.computer === null),
	);
	assert.deepEqual(rows.map(({ name, system, state }) => `${name}: ${system}, ${state}`).sort(), [
		"A command: macos, download",
		"Never opened: windows, installed",
		"Signed in: windows, installed",
	]);
	const used = rows.find(({ app }) => app === had.used.app)!;
	assert.deepEqual([used.computer, used.opened, used.lastUsedAt !== null], ["Desk PC", true, true]);
	assert.equal(((await whoIs(w, had.used.token)) as PagePerson).person, w.me.person, "still signed in");
	assert.equal((await redeem(w, had.used.start, had.used.token)).status, 200, "its icon opens it");
	assert.equal((await redeem(w, had.unopened.start)).status, 200, "the start on the PC is still good");
	const script = await (await request(w, `/x/badlogic.desktop-apps/mac/${had.command}`)).text();
	assert.equal((await redeem(w, startIn(script))).status, 200, "the command is still good");
	const phone = await mineSignedIn(w, w.me, (apps, ctx) =>
		apps.download({ workspace: w.home, name: "New", icon: ICON, system: "phone" }, ctx),
	);
	assert.equal(phone.kind, "phone");
	await mineSignedIn(w, w.me, (apps, ctx) => apps.remove({ app: had.used.app as AppId }, ctx));
	assert.equal(await whoIs(w, had.used.token), null);
	assert.deepEqual(await readdir(join(had.folder, "Pi Apps/apps")), [had.unopened.app], "taken off the PC");
}

it("a Pi started again with the update keeps every app, link and sign-in", only, async () => {
	folder = await pluginCopy(false, BEFORE);
	const w = await world(folder);
	open = w;
	const had = await before(w);
	await updated(folder);
	const again = await w.renamed(["pi.example.test"]);
	open = again;
	await goesOn(again, had);
	assert.deepEqual(again.server.errors, []);
});

describe("an apply in a running Pi", () => {
	const TITLE = "document.title";

	async function apply(w: PageWorld): Promise<void> {
		await updated(folder!);
		await until(w.server.plugins, ({ dirty }) => dirty.length > 0, context);
		const result = await w.server.apply(context);
		assert.equal(result.stopped, undefined);
	}

	it("with the list open: it stays and has every app", only, async () => {
		folder = await pluginCopy(false, BEFORE);
		const w = await pageWorld(folder, DESKTOP);
		open = w;
		const had = await before(w);
		const b = w.page.browser;
		await w.page.open(`/at/w/${w.home}/t/${had.thing}`);
		await b.wait(shown("[data-desktop-apps-install]"));
		await b.settled("[data-desktop-apps-install]");
		await b.click("[data-desktop-apps-install]");
		await b.wait(shown("[data-desktop-apps-mine]"));
		await b.settled("[data-desktop-apps-sheet]");
		await b.click("[data-desktop-apps-mine]");
		await b.wait(shown(`[data-desktop-apps-app="${had.used.app}"]`));
		await b.settled(`[data-desktop-apps-app="${had.used.app}"]`);
		await shot(w, "update-list-before");
		await b.evaluate("window.isSamePage = true");
		await apply(w);
		await b.wait(shown(`[data-desktop-apps-app="${had.used.app}"]`));
		assert.equal(await b.evaluate('document.querySelectorAll("[data-desktop-apps-app]").length'), 3);
		await shot(w, "update-list-after");
		assert.equal(await b.evaluate("window.isSamePage"), true, "without a reload");
		await goesOn(w, had);
	});

	it("with an app open and signed in: its window shows its thing on, also after a reload", only, async () => {
		folder = await pluginCopy(false, BEFORE);
		const w = await pageWorld(folder, { width: 460, height: 520, phone: false });
		open = w;
		const had = await before(w);
		const b: Browser = w.page.browser;
		const signIn = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;
		await b.evaluate(`localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
		await b.evaluate(
			`void (location.href = ${JSON.stringify(`/_pi-roam/sign-in/desktop-app/#${had.unopened.start}`)})`,
		);
		await b.wait(`${TITLE} === "Budget" || ${TITLE} === "Never opened"`);
		await b.wait(shown("[data-desktop-apps-window]"));
		const own = await b.evaluate(signIn);
		assert.ok(own);
		await b.evaluate("window.isSamePage = true");
		await apply(w);
		await b.wait(shown("[data-desktop-apps-window]"));
		await b.wait(says("Budget"));
		assert.equal(await b.evaluate("window.isSamePage"), true, "without a reload");
		await shot(w, "update-window-after");
		await b.reload();
		await b.wait(shown("[data-desktop-apps-window]"));
		await b.wait(says("Budget"));
		assert.equal(await b.evaluate(signIn), own, "the same sign-in all along");
		const [row] = (await listed(w, w.me)).filter(({ app }) => app === had.unopened.app);
		assert.deepEqual([row!.opened, row!.lastUsedAt !== null], [true, true]);
	});
});
