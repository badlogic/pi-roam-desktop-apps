// An app's one-time sign-in and the downloads that carry it, over HTTP on a real server: a link is one app's and one
// person's, used once, runs out, and ends with the app, its person and what it shows. Nothing says a secret.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SignInProviders, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { type PagePerson, person, within } from "@earendil-works/pi-roam/v1/testing";
import type { HandedOut } from "../own.ts";
import facet from "../server.ts";
import { DESKTOP_APP, desktopAppProvider, signInApp } from "../sign-in.ts";
import { AppsStore } from "../store.ts";
import {
	as,
	browserOf,
	giveRole,
	HOST,
	ICON,
	listed,
	makeComputer,
	makeDocument,
	mine,
	mineSignedIn,
	pluginCopy,
	redeem,
	refusedWith,
	request,
	signedIn,
	startIn,
	startOf,
	type World,
	whoIs,
	world,
} from "./world.ts";

let w: World;
let plugin: string;

before(async () => {
	plugin = await pluginCopy();
	w = await world(plugin);
});
after(async () => {
	const { errors } = w.server;
	await w.close();
	await rm(plugin, { recursive: true, force: true });
	assert.deepEqual(errors, []);
});

const DAY = 24 * 60 * 60_000;

function download(who: PiRoamPrincipal, system: "windows" | "macos", name: string, thing?: string): Promise<HandedOut> {
	const args = { workspace: w.home, name, icon: ICON, system };
	const isSignedIn = who.kind === "person" && who.signIn !== undefined;
	return (isSignedIn ? mineSignedIn : mine)(w, who, (apps, ctx) =>
		apps.download({ ...args, ...(thing && { thing: thing as never }) }, ctx),
	);
}

/** The path of a Mac command's address. */
function pathOf(handed: HandedOut): string {
	assert.equal(handed.kind, "macos");
	const found = /^curl -fsSL '(https:\/\/[A-Za-z0-9.-]+)(\/x\/[A-Za-z0-9._~/-]+)' \| sh$/.exec(
		(handed as Extract<HandedOut, { kind: "macos" }>).command,
	);
	assert.ok(found, "a command nothing in needs quoting");
	assert.equal(found[1], `https://${HOST}`);
	return found[2]!;
}

/** The app.json and icon a Windows download carries, read as the launcher reads them. */
function carried(file: Buffer) {
	assert.equal(file.toString("latin1", file.length - 8), "PIAPP001");
	const [json, ico] = [file.readUInt32LE(file.length - 16), file.readUInt32LE(file.length - 12)];
	const at = file.length - 16 - ico;
	const app = JSON.parse(file.subarray(at - json, at).toString()) as Record<string, string>;
	return { app, ico: file.subarray(at, at + ico), exe: file.subarray(0, at - json) };
}

/** A person's app on a Mac: the path its command fetches, and its start's token, as the script then has it. */
async function macApp(who: PiRoamPrincipal, name: string, thing?: string) {
	const handed = await download(who, "macos", name, thing);
	const path = pathOf(handed);
	const token = startIn(await (await request(w, path)).text());
	assert.ok(token, "the command fetches a start");
	return { app: handed.app, path, token };
}

/** What a Mac command's address says that can't be used. */
const USED = /used already or ran out/;
const says = async (path: string) => (await request(w, path)).text();

/** A person with a sign-in from before anything they do here, as everyone who comes to a page has. */
async function newPerson(name: string, role: "viewer" | "editor" | "none" = "viewer"): Promise<PagePerson> {
	const made = await person(w.server, role === "none" ? { name } : { name, in: [w.home], role }, context);
	await signedIn(w, made);
	return made;
}

const browser = (who: PiRoamPrincipal) => browserOf(w, who as PagePerson);

/** The person's sign-ins now, and what ends them. */
const signInsOf = ({ person }: PagePerson) =>
	w.server.host.root(async (ctx) => {
		const { rows } = await ctx.get(SignIns, {});
		return (await rows.ofPersonByLastUse.page({ person }, 1000, ctx)).items;
	}, context);
const endSignIns = ({ person }: PagePerson) =>
	w.server.host.root(async (ctx) => (await ctx.get(SignIns, {})).revokeOf({ persons: [person] }, ctx), context);

describe("an app's own sign-in makes no other", () => {
	/** What the server knows the holder of `token` as. */
	const holderOf = (token: string) =>
		w.server.host.root(async (ctx) => {
			const principal = await (await ctx.get(SignIns, {})).verify(token, ctx);
			assert.ok(principal?.kind === "person" && principal.signIn !== undefined);
			return principal;
		}, context);

	it("is refused an install, a new sign-in and a download, in words; its list and Remove stay", async () => {
		const ann = await newPerson("Ann", "editor");
		const { app, token } = await macApp(ann, "The app");
		const as = await holderOf((await redeem(w, token)).token!);
		const { machine, folder } = await makeComputer(w, w.home, "Ann's PC", "windows");
		const args = { workspace: w.home, name: "Another", icon: ICON };
		const count = (await signInsOf(ann)).length;
		await mineSignedIn(w, as, async (apps, ctx) => {
			await refusedWith(apps.install({ ...args, machine }, ctx), "fromApp");
			await refusedWith(apps.renew({ app }, ctx), "fromApp");
			await refusedWith(apps.download({ ...args, system: "windows" }, ctx), "fromApp");
			await refusedWith(apps.download({ ...args, system: "macos" }, ctx), "fromApp");
		});
		assert.ok(!existsSync(join(folder, "commands.log")), "nothing ran on the computer");
		assert.deepEqual(
			(await listed(w, ann)).map((row) => row.app),
			[app],
		);
		assert.equal((await signInsOf(ann)).length, count);
		// The same person in a browser of theirs may.
		const other = await mineSignedIn(w, await holderOf(await browser(ann)), (apps, ctx) =>
			apps.download({ ...args, system: "macos" }, ctx),
		);
		assert.equal(other.kind, "macos");
		await mineSignedIn(w, as, (apps, ctx) => apps.remove({ app: other.app }, ctx));
		await mineSignedIn(w, as, (apps, ctx) => apps.remove({ app }, ctx));
		assert.deepEqual(await listed(w, ann), []);
	});

	it("fetches no Windows file, which would hold one: not of another app, not of its own", async () => {
		const ann = await newPerson("Ann");
		const own = await download(await signedIn(w, ann), "windows", "Own");
		assert.ok(own.kind === "windows");
		const file = Buffer.from(await (await request(w, own.url)).arrayBuffer());
		const start = /"start":"([^"]+)"/.exec(file.toString("latin1"))![1]!;
		const app = (await redeem(w, startOf(start).token)).token!;
		const other = await download(await signedIn(w, ann), "windows", "Other");
		for (const each of [own.app, other.app]) {
			const answer = await request(w, `/x/badlogic.desktop-apps/windows/${each}`, { token: app });
			assert.equal(answer.status, 403);
			assert.ok(!(await answer.text()).includes("PIAPP001"));
		}
		assert.ok(other.kind === "windows");
		assert.equal((await request(w, other.url)).status, 200, "the browser it was made in still gets it");
	});

	it("nor does one that ended while its page is still open", async () => {
		const ann = await newPerson("Ann");
		const { app, token } = await macApp(ann, "Ended");
		const as = await holderOf((await redeem(w, token)).token!);
		await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx));
		const args = { workspace: w.home, name: "Another", icon: ICON, system: "macos" as const };
		await refusedWith(
			mineSignedIn(w, as, (apps, ctx) => apps.download(args, ctx)),
			"noSignIn",
		);
	});

	it("is known to Pi before anything of the plugin has opened", () => {
		const given: unknown[] = [];
		const self = { contribute: (registry: unknown, value: unknown) => void given.push(registry, value) };
		// A host that opens nothing: what is given here is the facet's own, there from the first call on.
		const host = new Proxy({}, { get: () => () => undefined });
		facet.setup(host as never, self as never);
		const at = given.indexOf(SignInProviders);
		assert.equal(given[at + 1], desktopAppProvider);
	});

	it("says that its sign-ins link no device; a Pi that asks for that refuses one", async (t) => {
		assert.equal(desktopAppProvider.linksDevices, false);
		const ann = await newPerson("Ann");
		const { token } = await macApp(ann, "Linking");
		const as = await holderOf((await redeem(w, token)).token!);
		const linked = w.server.host.root(
			async (ctx) => (await ctx.get(MySignIns, {})).linkDevice({ origin: `https://${HOST}` }, ctx),
			context,
			{ principal: as },
		);
		const isLinked = await linked.then(
			() => true,
			() => false,
		);
		if (isLinked) t.skip("this Pi doesn't know linksDevices yet: 1.12.0 doesn't");
		else await refusedWith(linked, "linkNotHere");
	});
});

describe("an app that is removed on its computer", () => {
	const removed = (token?: string) =>
		request(w, "/_pi-roam/sign-in/desktop-app/removed", { method: "POST", ...(token && { token }) });

	it("ends its own sign-in and goes from the list, once; its person's others stay", async () => {
		const ann = await newPerson("Ann");
		const [one, other] = [await macApp(ann, "Going"), await macApp(ann, "Staying")];
		const [going, staying] = [(await redeem(w, one.token)).token!, (await redeem(w, other.token)).token!];
		const next = await mine(w, ann, (apps, ctx) => apps.renew({ app: one.app }, ctx));
		assert.ok(next.kind === "macos");
		const answer = await removed(going);
		assert.deepEqual(
			[answer.status, answer.headers.get("cache-control"), await answer.text()],
			[200, "no-store", "{}"],
		);
		assert.equal(await whoIs(w, going), null);
		assert.match(await says(pathOf(next)), USED, "nothing of it is good any more");
		assert.ok(await whoIs(w, staying));
		assert.deepEqual(
			(await listed(w, ann)).map(({ name }) => name),
			["Staying"],
		);
		assert.notEqual((await removed(going)).status, 200, "the same again changes nothing");
		assert.deepEqual(
			(await listed(w, ann)).map(({ name }) => name),
			["Staying"],
		);
		assert.ok(await whoIs(w, staying));
	});

	it("is nobody else's to end: refused for a browser, another person, the server and nobody, and nothing changes", async () => {
		const ann = await newPerson("Ann");
		const { app, token } = await macApp(ann, "Stays");
		const signIn = (await redeem(w, token)).token!;
		const before = await signInsOf(ann);
		const others = [
			await browser(ann),
			await browser(w.me),
			w.server.token({ kind: "server" }),
			undefined,
			"nonsense",
		];
		for (const each of others) assert.ok([401, 403].includes((await removed(each)).status), String(each?.length));
		assert.equal(
			(await request(w, "/_pi-roam/sign-in/desktop-app/removed", { token: signIn })).status,
			200,
			"to look at the page ends nothing",
		);
		assert.deepEqual(
			(await listed(w, ann)).map((row) => row.app),
			[app],
		);
		assert.equal((await signInsOf(ann)).length, before.length + 1);
		assert.ok(await whoIs(w, signIn));
	});

	it("finds its sign-in among many others, also once its person removed it in the list", async () => {
		const ann = await newPerson("Ann");
		const { token, app } = await macApp(ann, "One of many");
		const signIn = (await redeem(w, token)).token!;
		for (let at = 0; at < 130; at++) await signedIn(w, ann);
		await w.server.host.root(
			async (ctx) => (await ctx.get(AppsStore, {})).remove({ app, person: ann.person }, ctx),
			context,
		);
		assert.equal((await removed(signIn)).status, 200);
		assert.equal(await whoIs(w, signIn), null);
	});
});

describe("a link", () => {
	it("signs in its person, once, as the app, and opens the app's address", async () => {
		const ann = await newPerson("Ann");
		const thing = await makeDocument(w, w.home, "Plan");
		const { app, token } = await macApp(ann, "Plan", thing);
		const answer = await redeem(w, token);
		assert.equal(answer.open, `/at/w/${w.home}/t/${thing}?app=badlogic.desktop-apps.window`);
		const who = await whoIs(w, answer.token!);
		assert.equal(who?.kind === "person" && who.person, ann.person);
		assert.deepEqual(await redeem(w, token), { status: 403 }, "used up");
		const mySignIns = await as(w, ann, async (ctx) => {
			const signIns = await ctx.get(MySignIns, {});
			return (await until(signIns.list, ({ rows }) => rows.length > 1, within("Ann's sign-ins", ctx))).rows;
		});
		assert.deepEqual(
			mySignIns.filter(({ provider }) => provider !== "test").map(({ provider, label }) => ({ provider, label })),
			[{ provider: DESKTOP_APP, label: "Plan (desktop app)" }],
			"a sign-in of its own in the person's list",
		);
		const rows = await w.server.host.root(
			async (ctx) =>
				(await (await ctx.get(SignIns, {})).rows.ofIdentity.page({ provider: DESKTOP_APP, subject: app }, 9, ctx))
					.items,
			context,
		);
		assert.equal(rows.length, 1, "its subject is the app's id");
	});

	it("signs in once also when two start at the same moment", async () => {
		const { token } = await macApp(await newPerson("Two"), "Two");
		const answers = await Promise.all([redeem(w, token), redeem(w, token), redeem(w, token)]);
		assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 403, 403]);
	});

	it("runs out: a download's after a day", async (t: TestContext) => {
		const { token } = await macApp(await newPerson("Late"), "Late");
		const now = Date.now();
		t.mock.method(Date, "now", () => now + DAY + 1000);
		assert.equal((await redeem(w, token)).status, 403);
	});

	it("is good for its own app alone, and nothing that is no link is one", async () => {
		const ann = await newPerson("Ann");
		const one = await macApp(ann, "One");
		const other = await macApp(ann, "Other");
		const secret = other.token.split(".")[1]!;
		for (const token of [`${one.app}.${secret}`, `${one.app}.`, one.app, "", "x".repeat(5000), null, 42, {}, ["a"]])
			assert.equal(
				(await redeem(w, token)).status,
				token === "x".repeat(5000) ? 413 : 403,
				JSON.stringify(token).slice(0, 60),
			);
		assert.equal((await redeem(w, one.token)).status, 200, "none of it used the real one up");
	});

	it("goes on for a browser that is signed in as this very app, and for no other", async () => {
		const ann = await newPerson("Ann");
		const one = await macApp(ann, "One");
		const other = await macApp(ann, "Other");
		const first = await redeem(w, one.token);
		const others = await redeem(w, other.token);
		const again = await redeem(w, one.token, first.token);
		assert.deepEqual(again, { status: 200, open: first.open }, "no new sign-in, only the way on");
		assert.equal((await redeem(w, one.token, others.token)).status, 409, "signed in as another app of hers");
	});

	it("is left alone by a browser that is signed in as anyone or anything else, which keeps its sign-in", async () => {
		const ann = await newPerson("Ann");
		const { token } = await macApp(ann, "Mine");
		const other = await macApp(ann, "Other");
		const app = (await redeem(w, other.token)).token!;
		for (const signIn of [await browser(ann), await browser(w.me), app, w.server.token({ kind: "server" })])
			assert.deepEqual(await redeem(w, token, signIn), { status: 409, other: true });
		assert.ok(await whoIs(w, app));
		const ended = await browser(ann);
		await w.server.host.root(async (ctx) => {
			const principal = await (await ctx.get(SignIns, {})).verify(ended, ctx);
			assert.ok(principal?.kind === "person");
			await (await ctx.get(SignIns, {})).revoke({ person: ann.person, signIn: principal.signIn! }, ctx);
		}, context);
		assert.equal((await redeem(w, token, ended)).status, 200, "still good, and an ended sign-in is none");
	});

	it("dies with End sign-ins, for good: also once its person signed in again", async () => {
		const ann = await newPerson("Ann");
		const link = await macApp(ann, "Unopened");
		const command = pathOf(await download(ann, "macos", "Unfetched"));
		const file = await download(await signedIn(w, ann), "windows", "Unfetched file");
		await endSignIns(ann);
		assert.equal((await redeem(w, link.token)).status, 403);
		assert.match(await says(command), USED);
		await signedIn(w, ann);
		assert.match(await says(command), USED);
		const path = `/x/badlogic.desktop-apps/windows/${file.app}`;
		assert.equal((await request(w, path, { token: await browser(ann) })).status, 404);
		assert.equal((await redeem(w, link.token)).status, 403);
		assert.equal((await redeem(w, (await macApp(ann, "New")).token)).status, 200, "what is made after it is good");
	});

	it("stays good when its person signs out of one browser and has another from before", async () => {
		const ann = await newPerson("Ann");
		const here = await signedIn(w, ann);
		const { token } = await macApp(ann, "Unopened");
		await signedIn(w, ann);
		assert.ok(here.kind === "person");
		await w.server.host.root(async (ctx) => {
			await (await ctx.get(SignIns, {})).revoke({ person: ann.person, signIn: here.signIn! }, ctx);
		}, context);
		assert.equal((await redeem(w, token)).status, 200);
	});

	it("finds the one sign-in from before among many newer ones", async () => {
		const ann = await newPerson("Ann");
		const { token } = await macApp(ann, "Unopened");
		const { token: late } = await macApp(ann, "Late");
		for (let at = 0; at < 230; at++) await signedIn(w, ann);
		assert.equal((await signInsOf(ann)).length, 231);
		assert.equal((await redeem(w, token)).status, 200);
		await w.server.host.root(async (ctx) => {
			const signIns = await ctx.get(SignIns, {});
			const oldest = (await signInsOf(ann)).toSorted((a, b) => a.createdAt - b.createdAt)[0]!;
			await signIns.revoke({ person: ann.person, signIn: oldest.signIn }, ctx);
		}, context);
		assert.equal((await redeem(w, late)).status, 403, "and none of them stands for it");
	});

	it("gives a new sign-in to an app whose own is the only one from before", async () => {
		const ann = await newPerson("Ann");
		const first = await macApp(ann, "Only");
		const own = (await redeem(w, first.token)).token!;
		const next = await mineSignedIn(w, await signedIn(w, ann), (apps, ctx) => apps.renew({ app: first.app }, ctx));
		assert.ok(next.kind === "macos");
		const token = startIn(await says(pathOf(next)))!;
		await w.server.host.root(async (ctx) => {
			const signIns = await ctx.get(SignIns, {});
			for (const { signIn, provider } of await signInsOf(ann))
				if (provider !== DESKTOP_APP) await signIns.revoke({ person: ann.person, signIn }, ctx);
		}, context);
		const second = await redeem(w, token, own);
		assert.equal(second.status, 200);
		assert.ok(await whoIs(w, second.token!));
		assert.equal(await whoIs(w, own), null);
	});

	it("gives the app one sign-in: a new start ends the one before", async () => {
		const ann = await signedIn(w, await newPerson("Ann"));
		const first = await macApp(ann, "Once");
		const { token } = await redeem(w, first.token);
		const next = await mineSignedIn(w, ann, (apps, ctx) => apps.renew({ app: first.app }, ctx));
		assert.ok(next.kind !== "asks");
		assert.equal(next.app, first.app);
		assert.ok(await whoIs(w, token!), "the old one stays until the new one is used");
		assert.ok(next.kind === "macos");
		const renewed = startIn(await says(pathOf(next)))!;
		const second = await redeem(w, renewed);
		assert.equal(await whoIs(w, token!), null);
		assert.ok(await whoIs(w, second.token!));
	});

	it("dies with Remove, used or not, and so does its sign-in", async () => {
		const ann = await newPerson("Ann");
		const unused = await macApp(ann, "Unused");
		const used = await macApp(ann, "Used");
		const waiting = await download(ann, "macos", "Waiting");
		const { token } = await redeem(w, used.token);
		for (const { app } of [unused, used, waiting])
			assert.deepEqual(await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "there" });
		assert.equal((await redeem(w, unused.token)).status, 403);
		assert.match(await says(pathOf(waiting)), USED);
		assert.equal(await whoIs(w, token!), null);
		assert.deepEqual(await redeem(w, used.token, token), { status: 403 });
	});

	it("leaves no sign-in when Remove comes between the link and its sign-in", async () => {
		const ann = await newPerson("Ann");
		const { app, token } = await macApp(ann, "Between");
		await w.server.host.root(async (ctx) => {
			const row = await (await ctx.get(AppsStore, {})).redeem({ app, secret: token.split(".")[1]! }, ctx);
			await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx));
			assert.equal(await signInApp(row!, ctx), undefined);
			const left = await (await ctx.get(SignIns, {})).rows.ofIdentity.page(
				{ provider: DESKTOP_APP, subject: app },
				9,
				ctx,
			);
			assert.deepEqual(left.items, []);
		}, context);
	});

	it("leaves no sign-in when Remove and the first start meet", async () => {
		const ann = await newPerson("Ann");
		for (let round = 0; round < 40; round++) {
			const { app, token } = await macApp(ann, `Race ${round}`);
			const starting = redeem(w, token);
			for (let turn = 0; turn < round; turn++) await new Promise((resolve) => setImmediate(resolve));
			await mineSignedIn(w, ann, (apps, ctx) => apps.remove({ app }, ctx));
			const answer = await starting;
			if (answer.token !== undefined) assert.equal(await whoIs(w, answer.token), null, `round ${round}`);
		}
	});

	it("dies with its person, and their list with them", async () => {
		const ann = await newPerson("Ann");
		const { app, token } = await macApp(ann, "Ann's");
		await as(w, w.me, async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: ann.person }, ctx));
		assert.equal((await redeem(w, token)).status, 403);
		const left = () => w.server.host.root(async (ctx) => (await ctx.get(AppsStore, {})).one({ app }, ctx), context);
		while ((await left()) !== null) await new Promise((resolve) => setTimeout(resolve, 10));
	});

	it("signs in nobody to what its person may no longer read", async () => {
		const ann = await newPerson("Ann", "none");
		const thing = await makeDocument(w, w.home, "For a while");
		await giveRole(w, ann, "viewer", w.home, thing);
		const { token } = await macApp(ann, "While", thing);
		const path = pathOf(await download(ann, "macos", "Waiting", thing));
		await giveRole(w, ann, "none", w.home, thing);
		assert.match(await says(path), USED);
		assert.equal((await redeem(w, token)).status, 403);
	});
});

describe("a guest with one thing", () => {
	it("signs in as themself, with that thing and nothing more", async () => {
		const guest = await newPerson("Gus", "none");
		const thing = await makeDocument(w, w.home, "Shared");
		const secret = await makeDocument(w, w.home, "Not shared");
		await giveRole(w, guest, "viewer", w.home, thing);
		await refusedWith(download(guest, "macos", "x", secret), "noTarget");
		await refusedWith(download(guest, "macos", "x"), "noTarget");
		const { token } = await macApp(guest, "Shared", thing);
		const answer = await redeem(w, token);
		const who = (await whoIs(w, answer.token!))!;
		assert.equal(who.kind === "person" && who.person, guest.person);
		await as(w, who, async (ctx) => {
			await assert.rejects(async () => {
				const home = await ctx.get(Workspace, { workspace: w.home });
				await withTicks(home, "make")!.makeThing({ kind: "x" as never, name: "x", input: {} }, ctx);
			});
		});
	});
});

describe("the Windows download", () => {
	const file = async (url: string, token?: string) => request(w, url, token === undefined ? {} : { token });

	it("is the launcher with the app in it, named after it, fetched once by its person", async () => {
		const ann = await signedIn(w, await newPerson("Ann"));
		const thing = await makeDocument(w, w.home, "Budget");
		const handed = await download(ann, "windows", "Büdget: 家/1", thing);
		assert.equal(handed.kind, "windows");
		const { url, app } = handed as Extract<HandedOut, { kind: "windows" }>;
		const answer = await file(url);
		assert.equal(answer.status, 200);
		assert.match(
			answer.headers.get("content-disposition")!,
			/^attachment;.*filename\*=UTF-8''B%C3%BCdget-%20%E5%AE%B6-1\.exe/,
		);
		assert.equal(answer.headers.get("cache-control"), "no-store");
		const got = carried(Buffer.from(await answer.arrayBuffer()));
		assert.deepEqual(got.exe, await readFile(join(plugin, "launcher/bin/pi-app.exe")));
		assert.equal(got.ico.readUInt16LE(2), 1);
		assert.deepEqual([got.app.id, got.app.name], [app, "Büdget: 家/1"]);
		assert.ok(!url.includes(startOf(got.app.start!).token.split(".")[1]!), "the address has no part of the start");
		assert.equal((await redeem(w, startOf(got.app.start!).token)).status, 200);
		assert.equal((await file(url)).status, 401, "an address is for one fetch");
	});

	it("is for its person alone, signed in", async () => {
		const ann = await signedIn(w, await newPerson("Ann"));
		const mallory = await newPerson("Mallory", "editor");
		const { app } = await download(ann, "windows", "Mine");
		const path = `/x/badlogic.desktop-apps/windows/${app}`;
		assert.equal((await file(path)).status, 401);
		assert.equal((await file(path, await browser(mallory))).status, 404);
		assert.equal((await file(path, w.server.token({ kind: "server" }))).status, 404);
		assert.equal((await file("/x/badlogic.desktop-apps/windows/..%2f..%2fetc", await browser(ann))).status, 400);
		assert.equal((await file(path, await browser(ann))).status, 200);
		assert.equal((await file(`${path.slice(0, -1)}!`, await browser(ann))).status, 404);
	});

	it("needs a sign-in to hand out", async () => {
		const ann = await newPerson("Ann");
		await assert.rejects(
			w.server.host.root(
				async (ctx) => {
					const { MyDesktopApps } = await import("../own.ts");
					return (await ctx.get(MyDesktopApps, {})).download(
						{ workspace: w.home, name: "x", icon: ICON, system: "windows" },
						ctx,
					);
				},
				context,
				{ principal: ann },
			),
			/needs a sign-in/,
		);
	});

	it("fetched again gets a new start, the one before dead", async () => {
		const ann = await newPerson("Ann");
		const { app } = await download(await signedIn(w, ann), "windows", "Twice");
		const path = `/x/badlogic.desktop-apps/windows/${app}`;
		const start = async () => {
			const answer = await file(path, await browser(ann));
			return startOf(carried(Buffer.from(await answer.arrayBuffer())).app.start!).token;
		};
		const first = await start();
		const second = await start();
		assert.equal((await redeem(w, first)).status, 403);
		assert.equal((await redeem(w, second)).status, 200);
	});

	it("is one more app each time it is asked for, and the same one when it is renewed", async () => {
		const ann = await signedIn(w, await newPerson("Ann"));
		const first = await download(ann, "windows", "One PC");
		const second = await download(ann, "windows", "Another PC");
		assert.notEqual(second.app, first.app);
		const again = await mineSignedIn(w, ann, (apps, ctx) => apps.renew({ app: first.app }, ctx));
		assert.ok(again.kind === "windows");
		assert.equal(again.app, first.app);
		assert.equal((await file(again.url)).status, 200);
		const rows = await listed(w, ann, (rows) => rows.length === 2);
		assert.deepEqual(
			rows.map(({ name, fetched }) => [name, fetched]),
			[
				["One PC", true],
				["Another PC", false],
			],
		);
	});
});

describe("the Mac's command", () => {
	it("fetches a script that installs the app, once; the command never holds what signs in", async () => {
		const ann = await newPerson("Ann");
		const name = "Mac'; touch /tmp/pwned; '";
		const handed = await download(ann, "macos", name);
		const path = pathOf(handed);
		assert.equal((await request(w, path, { method: "HEAD" })).status, 405, "a look at it uses nothing up");
		const answer = await request(w, path);
		assert.equal(answer.status, 200);
		assert.equal(answer.headers.get("cache-control"), "no-store");
		const script = await answer.text();
		assert.ok(!script.includes("touch"), "no name in the script as text");
		const home = await mkdtemp(join(tmpdir(), "desktop-apps-mac-"));
		await writeFile(join(home, "script"), script);
		const { stdout } = await new Promise<{ stdout: string }>((resolve, reject) => {
			const env = { ...process.env, PI_APPS_HOME: home };
			execFile("/bin/sh", [join(home, "script")], { env }, (error, stdout) =>
				error ? reject(error) : resolve({ stdout }),
			);
		});
		assert.match(stdout, /"ok":true/);
		assert.match(await readFile(join(home, "commands.log"), "utf8"), / --open\n$/);
		const { token } = startOf(await readFile(join(home, "Pi Apps", handed.app, "start"), "utf8"));
		assert.equal(JSON.parse(await readFile(join(home, "Pi Apps", handed.app, "app.json"), "utf8")).name, name);
		await rm(home, { recursive: true });
		assert.ok(!existsSync("/tmp/pwned"));

		const key = path.split("/").at(-1)!;
		assert.ok(!key.includes(token.split(".")[1]!), "the start is not in the command");
		assert.equal((await redeem(w, key)).status, 403, "the command's key signs in nobody");
		assert.match(await says(path), USED);
		assert.equal((await redeem(w, token)).status, 200, "none of it used the start up");
	});

	it("gives its script to one of two that ask at once", async () => {
		const path = pathOf(await download(await newPerson("Ann"), "macos", "Twice"));
		const scripts = await Promise.all([says(path), says(path), says(path)]);
		assert.equal(scripts.filter((script) => startIn(script) !== undefined).length, 1);
	});

	it("needs its own key: another uses nothing up", async () => {
		const path = pathOf(await download(await newPerson("Ann"), "macos", "Guessed"));
		assert.match(await says(`${path.slice(0, path.lastIndexOf("."))}.${"A".repeat(43)}`), USED);
		assert.ok(startIn(await says(path)));
	});

	it("runs out after a day", async (t: TestContext) => {
		const path = pathOf(await download(await newPerson("Ann"), "macos", "Late"));
		const now = Date.now();
		t.mock.method(Date, "now", () => now + DAY + 1000);
		assert.match(await says(path), USED);
	});

	it("says what is wrong in a script that fails, the same for every wrong address", async () => {
		const { app } = await macApp(await newPerson("Ann"), "x");
		const answers = await Promise.all(
			[`${app}.wrong`, `${app}`, "nosuchapp1.x", "x"].map(async (key) => {
				const answer = await request(w, `/x/badlogic.desktop-apps/mac/${key}`);
				return `${answer.status} ${await answer.text()}`;
			}),
		);
		assert.equal(new Set(answers).size, 1);
		assert.match(answers[0]!, /exit 1\n$/);
	});

	it("is not a way to a Windows app's secret", async () => {
		const ann = await newPerson("Ann");
		const { app } = await download(await signedIn(w, ann), "windows", "x");
		const answer = await request(w, `/x/badlogic.desktop-apps/windows/${app}`, { token: await browser(ann) });
		const { token } = startOf(carried(Buffer.from(await answer.arrayBuffer())).app.start!);
		assert.match(await says(`/x/badlogic.desktop-apps/mac/${token}`), USED);
		assert.equal((await redeem(w, token)).status, 200);
	});
});

describe("the page a start opens", () => {
	it("has its script by nonce, keeps nothing and says nothing of the app", async () => {
		const answer = await request(w, "/_pi-roam/sign-in/desktop-app/");
		assert.equal(answer.status, 200);
		assert.equal(answer.headers.get("cache-control"), "no-store");
		const nonce = /'nonce-([^']+)'/.exec(answer.headers.get("content-security-policy")!)![1];
		assert.ok((await answer.text()).includes(`<script nonce="${nonce}">`));
		assert.equal(
			(await request(w, "/_pi-roam/sign-in/desktop-app/page.css")).headers.get("content-type"),
			"text/css; charset=utf-8",
		);
	});
});

describe("secrets", () => {
	it("are in no row, no answer and no log", async (t: TestContext) => {
		const said: string[] = [];
		for (const level of ["log", "info", "warn", "error", "debug"] as const)
			t.mock.method(console, level, (...args: unknown[]) => void said.push(args.map(String).join(" ")));
		const written = t.mock.method(process.stderr, "write", (text: unknown) => said.push(String(text)) > 0);
		const ann = await newPerson("Ann");
		const { app, path, token } = await macApp(ann, "Quiet");
		const secret = token.split(".")[1]!;
		const key = path.slice(path.lastIndexOf(".") + 1);
		await redeem(w, `${app}.wrong`);
		await redeem(w, token);
		await redeem(w, token);
		written.mock.restore();
		for (const each of [secret, key]) {
			assert.ok(!said.join("\n").includes(each));
			assert.ok(!JSON.stringify(await listed(w, ann)).includes(each));
		}
		const stored = await w.server.host.root(async (ctx) => (await ctx.get(AppsStore, {})).one({ app }, ctx), context);
		assert.deepEqual(
			Object.keys(stored!).filter((key) => /hash|secret|start/i.test(key)),
			[],
		);
	});
});
