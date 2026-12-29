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
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { type PagePerson, person, within } from "@earendil-works/pi-roam/v1/testing";
import type { Handed } from "../own.ts";
import { DESKTOP_APP, signInApp } from "../sign-in.ts";
import { AppsStore } from "../store.ts";
import {
	as,
	giveRole,
	HOST,
	ICON,
	listed,
	makeDocument,
	mine,
	mineSignedIn,
	pluginCopy,
	redeem,
	refusedWith,
	request,
	signedIn,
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

function download(who: PiRoamPrincipal, system: "windows" | "macos", name: string, thing?: string): Promise<Handed> {
	const args = { workspace: w.home, name, icon: ICON, system };
	const isSignedIn = who.kind === "person" && who.signIn !== undefined;
	return (isSignedIn ? mineSignedIn : mine)(w, who, (apps, ctx) =>
		apps.download({ ...args, ...(thing && { thing: thing as never }) }, ctx),
	);
}

/** The path of a Mac command's address. */
function pathOf(handed: Handed): string {
	assert.equal(handed.kind, "macos");
	const found = /^curl -fsSL '(https:\/\/[A-Za-z0-9.-]+)(\/x\/[A-Za-z0-9._~/-]+)' \| sh$/.exec(
		(handed as Extract<Handed, { kind: "macos" }>).command,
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

/** A person's app on a Mac: its start's token, as the Mac's file has it. */
async function macApp(who: PiRoamPrincipal, name: string, thing?: string) {
	const handed = await download(who, "macos", name, thing);
	const path = pathOf(handed);
	return { app: handed.app, path, token: path.slice(path.lastIndexOf("/") + 1) };
}

const newPerson = (name: string, role: "viewer" | "editor" | "none" = "viewer"): Promise<PagePerson> =>
	person(w.server, role === "none" ? { name } : { name, in: [w.home], role }, context);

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
			return (await until(signIns.list, ({ rows }) => rows.length > 0, within("Ann's sign-ins", ctx))).rows;
		});
		assert.deepEqual(
			mySignIns.map(({ provider, label }) => ({ provider, label })),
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
		assert.equal((await redeem(w, one.token, others.token)).status, 403, "signed in as another app of hers");
		const browser = await w.server.host.root(
			async (ctx) =>
				(await ctx.get(SignIns, {})).issue(
					{ person: ann.person, name: "Ann", provider: "test", subject: "x", label: "", kind: "browser" },
					ctx,
				),
			context,
		);
		assert.equal((await redeem(w, one.token, browser.token)).status, 403, "her own browser is not the app");
	});

	it("gives the app one sign-in: a new start ends the one before", async () => {
		const ann = await signedIn(w, await newPerson("Ann"));
		const first = await macApp(ann, "Once");
		const { token } = await redeem(w, first.token);
		const next = await mineSignedIn(w, ann, (apps, ctx) => apps.renew({ app: first.app }, ctx));
		assert.equal(next.app, first.app);
		assert.ok(await whoIs(w, token!), "the old one stays until the new one is used");
		const renewed = pathOf(next).split("/").at(-1)!;
		const second = await redeem(w, renewed);
		assert.equal(await whoIs(w, token!), null);
		assert.ok(await whoIs(w, second.token!));
	});

	it("dies with Remove, used or not, and so does its sign-in", async () => {
		const ann = await newPerson("Ann");
		const unused = await macApp(ann, "Unused");
		const used = await macApp(ann, "Used");
		const { token } = await redeem(w, used.token);
		for (const { app } of [unused, used])
			assert.deepEqual(await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "there" });
		assert.equal((await redeem(w, unused.token)).status, 403);
		assert.equal((await request(w, unused.path)).status, 200);
		assert.match(await (await request(w, unused.path)).text(), /used already/);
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
		const { token, path } = await macApp(ann, "While", thing);
		await giveRole(w, ann, "none", w.home, thing);
		assert.match(await (await request(w, path)).text(), /used already/);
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
		const { url, app } = handed as Extract<Handed, { kind: "windows" }>;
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
		assert.equal((await file(path, w.server.token(mallory))).status, 404);
		assert.equal((await file(path, w.server.token({ kind: "server" }))).status, 404);
		assert.equal((await file("/x/badlogic.desktop-apps/windows/..%2f..%2fetc", w.server.token(ann))).status, 400);
		assert.equal((await file(path, w.server.token(ann))).status, 200);
		assert.equal((await file(`${path.slice(0, -1)}!`, w.server.token(ann))).status, 404);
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
			const answer = await file(path, w.server.token(ann));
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
		assert.deepEqual([again.kind, again.app], ["windows", first.app]);
		assert.equal((await file((again as Extract<Handed, { kind: "windows" }>).url)).status, 200);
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
	it("fetches a script that installs the app, as often as it is needed until the app first started", async () => {
		const ann = await newPerson("Ann");
		const { app, path, token } = await macApp(ann, "Mac'; touch /tmp/pwned; '");
		for (let time = 0; time < 2; time++) {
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
			assert.equal(startOf(await readFile(join(home, "Pi Apps", app, "start"), "utf8")).token, token);
			assert.equal(
				JSON.parse(await readFile(join(home, "Pi Apps", app, "app.json"), "utf8")).name,
				"Mac'; touch /tmp/pwned; '",
			);
			await rm(home, { recursive: true });
		}
		assert.ok(!existsSync("/tmp/pwned"));
		await redeem(w, token);
		assert.match(await (await request(w, path)).text(), /used already/);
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
		const answer = await request(w, `/x/badlogic.desktop-apps/windows/${app}`, { token: w.server.token(ann) });
		const { token } = startOf(carried(Buffer.from(await answer.arrayBuffer())).app.start!);
		assert.match(await (await request(w, `/x/badlogic.desktop-apps/mac/${token}`)).text(), /used already/);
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
		await request(w, path);
		await redeem(w, `${app}.wrong`);
		await redeem(w, token);
		await redeem(w, token);
		written.mock.restore();
		assert.ok(!said.join("\n").includes(secret));
		assert.ok(!JSON.stringify(await listed(w, ann)).includes(secret));
		const stored = await w.server.host.root(async (ctx) => (await ctx.get(AppsStore, {})).one({ app }, ctx), context);
		assert.deepEqual(
			Object.keys(stored!).filter((key) => /hash|secret|start/.test(key)),
			[],
		);
	});
});
