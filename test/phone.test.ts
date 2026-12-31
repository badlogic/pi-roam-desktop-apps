// An app on an iPhone, on the server: its link and what the page behind it gets. The page itself is in
// test/phone-page.test.ts.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, before, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import type { PhoneLink } from "../own.ts";
import {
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
const DAY = 24 * 60 * 60_000;

let w: NamedWorld;
let plugin: string;

before(async () => {
	plugin = await pluginCopy();
	w = await world(plugin, { hosts: [HOST] });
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

type Data = { app: string; name: string; start: string; open: string; small: string; large: string };
const ask = (token: unknown) => request(w, `${PHONE}/data`, { body: { token } });
const data = async (token: string): Promise<Data> => {
	const answer = await ask(token);
	assert.equal(answer.status, 200);
	assert.equal(answer.headers.get("cache-control"), "no-store");
	return (await answer.json()) as Data;
};
const rowOf = async (who: PagePerson, app: string) => (await listed(w, who)).find((row) => row.app === app);

describe("a phone's link", () => {
	it("brings a phone the app's name, icon and start, once; the start signs in once, as the app", async () => {
		const ann = await newPerson("Ann");
		const thing = await makeDocument(w, w.home, "Plan");
		const { app, url, key } = await link(ann, "The plan", thing);
		assert.equal(new URL(url).origin, `https://${HOST}`);
		assert.equal(new URL(url).pathname, PHONE, "the key is in the fragment, which no browser sends");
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

	it("counts no sign-in it makes itself as one from before it, though all in one millisecond", async (t: TestContext) => {
		const ann = await newPerson("Ann");
		const now = Date.now();
		t.mock.method(Date, "now", () => now);
		const { start } = await data((await link(ann, "Same moment")).key);
		await w.server.host.root(
			async (ctx) => (await ctx.get(SignIns, {})).revokeOf({ persons: [ann.person] }, ctx),
			context,
		);
		assert.equal((await redeem(w, start)).status, 403);
	});

	it("is a phone's alone: refused another kind of key, and by the Mac's address", async () => {
		const ann = await newPerson("Ann");
		const { app, key } = await link(ann, "Mine");
		for (const token of [undefined, "", app, `${app}.`, `${app}.x`, `${"a".repeat(12)}.${key.split(".")[1]}`])
			assert.equal((await ask(token)).status, 403, String(token));
		assert.match(await (await request(w, `/x/badlogic.desktop-apps/mac/${key}`)).text(), /used already or ran out/);
		const mac = await mine(w, ann, (apps, ctx) =>
			apps.download({ workspace: w.home, name: "Mac", icon: ICON, system: "macos" }, ctx),
		);
		assert.ok(mac.kind === "macos");
		const macKey = /mac\/([^']+)'/.exec(mac.command)![1]!;
		assert.equal((await ask(macKey)).status, 403);
		assert.doesNotMatch(
			await (await request(w, `/x/badlogic.desktop-apps/mac/${macKey}`)).text(),
			/used already or ran out/,
			"the Mac's command is still good",
		);
		assert.equal((await ask(key)).status, 200, "none of it used the key up");
	});

	it("is made by no app's own sign-in; made again it is the same app, and the old start is dead", async () => {
		const ann = await newPerson("Ann");
		const first = await link(ann, "Again");
		const { start } = await data(first.key);
		const next = await mine(w, ann, (apps, ctx) => apps.renew({ app: first.app }, ctx));
		assert.ok(next.kind === "phone");
		assert.equal(next.app, first.app);
		const again = await data(new URL(next.url).hash.slice(1));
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

it("the page behind it is by nonce, in no frame, and shown to anyone; it holds nothing", async () => {
	const answer = await request(w, PHONE);
	const page = await answer.text();
	const policy = answer.headers.get("content-security-policy")!;
	assert.match(policy, /default-src 'none'.*script-src 'nonce-([^']+)'.*frame-ancestors 'none'/);
	assert.doesNotMatch(policy, /unsafe/);
	assert.ok(page.includes(`nonce="${/'nonce-([^']+)'/.exec(policy)![1]}"`));
	assert.equal(answer.headers.get("cache-control"), "no-store");
	assert.equal((await request(w, `${PHONE}/page.css`)).headers.get("content-type"), "text/css; charset=utf-8");
});
