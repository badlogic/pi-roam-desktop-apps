// An app on a phone, on the server: its link, what the page behind it gets, how the app opens, and what of this Pi a
// frame may show. The phones' own part is in test/phone-page.test.ts.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, before, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import { otherOrigins } from "../address.ts";
import type { PhoneLink } from "../own.ts";
import {
	browserOf,
	HOST,
	ICON,
	listed,
	makeDocument,
	mine,
	type NamedWorld,
	pluginCopy,
	redeem,
	refusedWith,
	request,
	signedIn,
	whoIs,
	world,
} from "./world.ts";

const PHONE = "/x/badlogic.desktop-apps/phone";
const SECOND = "apps.example.test";
const DAY = 24 * 60 * 60_000;

let w: NamedWorld;
let plugin: string;

before(async () => {
	plugin = await pluginCopy();
	w = await world(plugin, { hosts: [HOST, SECOND] });
});
after(async () => {
	const { errors } = w.server;
	await w.close();
	await rm(plugin, { recursive: true });
	assert.deepEqual(errors, []);
});

async function newPerson(name: string): Promise<PagePerson> {
	const made = await person(w.server, { name, in: [w.home], role: "editor" }, context);
	await signedIn(w, made);
	return made;
}

/** The link of a new app of `who`, and its key. */
async function link(who: PiRoamPrincipal, name: string, thing?: string): Promise<PhoneLink & { key: string }> {
	const args = {
		workspace: w.home,
		name,
		icon: ICON,
		system: "phone" as const,
		...(thing && { thing: thing as never }),
	};
	const handed = await mine(w, who, (apps, ctx) => apps.download(args, ctx));
	assert.ok(handed.kind === "phone");
	return { ...handed, key: new URL(handed.url).hash.slice(1) };
}

type Data = { app: string; name: string; start: string; open: string; small: string; large: string; others: string[] };
const ask = (token: string, system: unknown = "ios", host = HOST) =>
	request(w, `${PHONE}/data`, { body: { token, system }, host });
const data = async (token: string, system: unknown = "ios", host = HOST): Promise<Data> => {
	const answer = await ask(token, system, host);
	assert.equal(answer.status, 200);
	assert.equal(answer.headers.get("cache-control"), "no-store");
	return (await answer.json()) as Data;
};
const open = async (app: string, token?: string) =>
	(await (await request(w, `${PHONE}/open`, { body: { app }, ...(token && { token }) })).json()) as {
		open?: string;
		name?: string;
		state?: string;
	};
const rowOf = async (who: PagePerson, app: string) => (await listed(w, who)).find((row) => row.app === app);

describe("a phone's link", () => {
	it("brings a phone the app's name, icon and start, once; the start signs in once, as the app", async () => {
		const ann = await newPerson("Ann");
		const thing = await makeDocument(w, w.home, "Plan");
		const { app, url, second, key } = await link(ann, "The plan", thing);
		assert.equal(new URL(url).origin, `https://${HOST}`);
		assert.equal(new URL(url).pathname, PHONE, "the key is in the fragment, which no browser sends");
		assert.equal(second, url.replace(HOST, SECOND));
		assert.deepEqual([(await rowOf(ann, app))!.system, (await rowOf(ann, app))!.fetched], ["phone", false]);

		const got = await data(key);
		assert.deepEqual([got.app, got.name], [app, "The plan"]);
		assert.equal(got.open, `/at/w/${w.home}/t/${thing}?app=badlogic.desktop-apps.window`);
		assert.match(got.small, /^data:image\/png;base64,iVBOR/);
		assert.ok(got.start.startsWith(`${app}.`) && got.start !== key);
		assert.deepEqual([(await rowOf(ann, app))!.system, (await rowOf(ann, app))!.fetched], ["ios", true]);
		assert.equal((await ask(key)).status, 403, "the key is used up");
		assert.equal((await redeem(w, key)).status, 403, "and never signed anyone in");

		assert.deepEqual((await data(got.start)).start, got.start, "the page asks again after a reload");
		const signedInAs = await redeem(w, got.start);
		assert.equal(((await whoIs(w, signedInAs.token!)) as PagePerson).person, ann.person);
		assert.equal((await ask(got.start)).status, 403, "a start that was used brings nothing");
		assert.equal((await redeem(w, got.start)).status, 403);
		const signIns = await w.server.host.root(async (ctx) => {
			const { rows } = await ctx.get(SignIns, {});
			return (await rows.ofIdentity.page({ provider: "desktop-app", subject: app }, 9, ctx)).items;
		}, context);
		assert.deepEqual(
			signIns.map(({ label }) => label),
			["The plan (phone app)"],
		);
	});

	it("runs out within the hour, its start within a day", async (t: TestContext) => {
		const ann = await newPerson("Ann");
		const [late, first] = [await link(ann, "Late"), await link(ann, "First")];
		const { start } = await data(first.key);
		const now = Date.now();
		t.mock.method(Date, "now", () => now + 61 * 60_000);
		assert.equal((await ask(late.key)).status, 403);
		assert.equal((await ask(start)).status, 200);
		t.mock.method(Date, "now", () => now + DAY + 1000);
		assert.equal((await ask(start)).status, 403);
		assert.equal((await redeem(w, start)).status, 403);
	});

	it("dies with Remove, with End sign-ins and with what it shows", async () => {
		const ann = await newPerson("Ann");
		const removed = await link(ann, "Removed");
		await mine(w, ann, (apps, ctx) => apps.remove({ app: removed.app }, ctx));
		assert.equal((await ask(removed.key)).status, 403);
		const ended = await link(ann, "Ended");
		const { start } = await data((await link(ann, "Ended too")).key);
		await w.server.host.root(
			async (ctx) => (await ctx.get(SignIns, {})).revokeOf({ persons: [ann.person] }, ctx),
			context,
		);
		assert.equal((await ask(ended.key)).status, 403);
		assert.equal((await redeem(w, start)).status, 403);
		await signedIn(w, ann);
		const thing = await makeDocument(w, w.home, "Going");
		const gone = await link(ann, "Going", thing);
		await w.server.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing }, ctx), context);
		assert.equal((await ask(gone.key)).status, 403);
	});

	it("is a phone's alone: refused for another system, another kind of key, and by the Mac's address", async () => {
		const ann = await newPerson("Ann");
		const { app, key } = await link(ann, "Mine");
		for (const system of [null, "windows", "phone", 1, {}]) assert.equal((await ask(key, system)).status, 403);
		for (const token of [undefined, "", app, `${app}.`, `${app}.x`, `${"a".repeat(12)}.${key.split(".")[1]}`])
			assert.equal((await ask(token as string)).status, 403, String(token));
		assert.match(await (await request(w, `/x/badlogic.desktop-apps/mac/${key}`)).text(), /used already or ran out/);
		const mac = await mine(w, ann, (apps, ctx) =>
			apps.download({ workspace: w.home, name: "Mac", icon: ICON, system: "macos" }, ctx),
		);
		assert.ok(mac.kind === "macos");
		assert.equal((await ask(/mac\/([^']+)'/.exec(mac.command)![1]!)).status, 403);
		assert.equal((await ask(key)).status, 200, "none of it used the key up");
	});

	it("is made by no app's own sign-in; made again it is the same app, and the old start is dead", async () => {
		const ann = await newPerson("Ann");
		const first = await link(ann, "Again");
		const { start } = await data(first.key, "android");
		const next = await mine(w, ann, (apps, ctx) => apps.renew({ app: first.app }, ctx));
		assert.ok(next.kind === "phone");
		assert.equal(next.app, first.app);
		const again = await data(new URL(next.url).hash.slice(1), "android");
		assert.equal((await redeem(w, start)).status, 403);
		const token = (await redeem(w, again.start)).token!;
		const as = await w.server.host.root(async (ctx) => (await ctx.get(SignIns, {})).verify(token, ctx), context);
		const { mineSignedIn } = await import("./world.ts");
		const args = { workspace: w.home, name: "No", icon: ICON, system: "phone" as const };
		await refusedWith(
			mineSignedIn(w, as!, (apps, ctx) => apps.download(args, ctx)),
			"fromApp",
		);
	});

	it("keeps its secrets out of every log and list", async (t: TestContext) => {
		const said: string[] = [];
		for (const method of ["log", "warn", "error"] as const)
			t.mock.method(console, method, (...args: unknown[]) => said.push(args.map(String).join(" ")));
		const ann = await newPerson("Ann");
		const { key } = await link(ann, "Quiet");
		const { start } = await data(key);
		const secrets = [key, start].map((each) => each.split(".")[1]!);
		const rows = JSON.stringify(await listed(w, ann));
		for (const secret of secrets) assert.ok(!said.join("\n").includes(secret) && !rows.includes(secret));
	});
});

describe("an app on Android", () => {
	it("opens with the sign-in its browser has, its person's; that is noted, and its start is dead then", async () => {
		const ann = await newPerson("Ann");
		const { app, key } = await link(ann, "Shared");
		const { start } = await data(key, "android");
		assert.deepEqual(await open(app), { state: "signIn" });
		assert.deepEqual(await open(app, await browserOf(w, w.me)), { state: "other" });
		assert.equal((await rowOf(ann, app))!.state, "download");
		assert.deepEqual(await open(app, await browserOf(w, ann)), {
			open: `/at/w/${w.home}?app=badlogic.desktop-apps.window`,
			name: "Shared",
		});
		const row = (await rowOf(ann, app))!;
		assert.deepEqual([row.state, row.opened, row.opensUntil], ["shared", true, 0]);
		assert.equal((await redeem(w, start)).status, 403);
		await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx));
		assert.deepEqual(await open(app, await browserOf(w, ann)), { state: "removed" });
	});

	it("doesn't open with another app's sign-in, and with its own is not noted as its browser's", async () => {
		const ann = await newPerson("Ann");
		const [one, two] = [await link(ann, "One"), await link(ann, "Two")];
		const token = (await redeem(w, (await data(one.key, "android")).start)).token!;
		await data(two.key, "android");
		assert.deepEqual(await open(two.app, token), { state: "signIn" });
		assert.equal((await open(one.app, token)).name, "One");
		assert.equal((await rowOf(ann, one.app))!.state, "download");
	});

	it("doesn't open what its person may no longer read, and says nothing of one that never was", async () => {
		const ann = await newPerson("Ann");
		const thing = await makeDocument(w, w.home, "Going");
		const { app } = await link(ann, "Going", thing);
		await w.server.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing }, ctx), context);
		assert.deepEqual(await open(app, await browserOf(w, ann)), { state: "removed" });
		assert.deepEqual(await open("abcdefghijkl"), { state: "removed" });
		for (const bad of ["", "../../x", "ABC", 7]) {
			assert.equal((await request(w, `${PHONE}/open`, { body: { app: bad } })).status, 403);
		}
	});
});

describe("another host name of this Pi", () => {
	it("is offered to the phone, but no address, no port and not the one it is at", () => {
		const hosts = new Set([HOST, SECOND, "10.0.0.7", "box", "x.example.test:8443", "[::1]"]);
		assert.deepEqual(otherOrigins(hosts, `https://${HOST}`), [`https://${SECOND}`]);
		assert.deepEqual(otherOrigins(hosts, `https://${SECOND}`), [`https://${HOST}`]);
		assert.deepEqual(otherOrigins(new Set([HOST]), `https://${HOST}`), []);
	});

	it("proves that it is this Pi by what only one with the app's start can check, to a page elsewhere", async () => {
		const { createHash } = await import("node:crypto");
		const sha = (text: string) => createHash("sha256").update(text).digest("hex");
		const ann = await newPerson("Ann");
		const { app, key } = await link(ann, "Moves");
		const got = await data(key, "android");
		assert.deepEqual(got.others, [`https://${SECOND}`]);
		const nonce = "0123456789abcdef0123456789abcdef";
		const here = async (query: string) => {
			const answer = await request(w, `${PHONE}/here?${query}`, { host: SECOND });
			assert.equal(answer.headers.get("access-control-allow-origin"), "*");
			return ((await answer.json()) as { proof: string | null }).proof;
		};
		assert.equal(await here(`app=${app}&nonce=${nonce}`), sha(`${nonce}.${sha(got.start.split(".")[1]!)}`));
		assert.equal(await here(`app=abcdefghijkl&nonce=${nonce}`), null);
		assert.equal(await here(`app=${app}&nonce=x`), null);
		assert.equal((await data(got.start, "android", SECOND)).start, got.start, "there the start brings the same");
	});
});

describe("what a frame on this Pi may show", () => {
	const WINDOW = `/at/w/x?app=badlogic.desktop-apps.window`;
	const get = async (path: string, headers: Record<string, string>) => {
		const { request: send } = await import("node:http");
		return new Promise<{ status: number; policy: string; frame: string | undefined }>((resolve, reject) => {
			const sent = send(
				{ host: "127.0.0.1", port: w.server.port, path, headers: { host: HOST, ...headers } },
				(answer) => {
					answer.resume();
					const { "content-security-policy": policy = "", "x-frame-options": frame } = answer.headers;
					resolve({ status: answer.statusCode!, policy: String(policy), frame: frame as string | undefined });
				},
			);
			sent.on("error", reject);
			sent.end();
		});
	};
	const framed = { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin" };

	it("is the window alone: every other page is refused to one, and shown on its own as before", async () => {
		assert.equal((await get(WINDOW, framed)).status, 200);
		assert.equal((await get(WINDOW.replace("/at", ""), framed)).status, 200);
		const others = ["/", "/w/x", "/at/w/x", "/-/x?app=badlogic.desktop-apps.window", "/w/x?app=pi.coding.app"];
		for (const path of [...others, "/_pi-roam/sign-in/desktop-app/", `${PHONE}/app/abcdefghijkl/x`]) {
			for (const dest of ["iframe", "frame", "embed", "object"])
				assert.notEqual((await get(path, { ...framed, "sec-fetch-dest": dest })).status, 200, path);
		}
		for (const path of others) assert.equal((await get(path, { "sec-fetch-dest": "document" })).status, 200, path);
	});

	it("only to this Pi's own origin, and the phone's own pages to nobody", async () => {
		assert.match((await get(WINDOW, framed)).policy, /frame-ancestors 'self'/);
		for (const path of [PHONE, `${PHONE}/app/abcdefghijkl`]) {
			const { status, policy } = await get(path, {});
			assert.equal(status, 200);
			assert.match(policy, /default-src 'none'.*frame-ancestors 'none'/);
			assert.doesNotMatch(policy, /unsafe/);
		}
	});
});
