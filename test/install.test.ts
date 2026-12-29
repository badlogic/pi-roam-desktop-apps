// Installing on connected computers, on a real server with computers that are folders of this machine: what reaches the
// launcher, who may, and what is left when it fails. One server; every case makes its own people, things and computers.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type MessageData,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { type AppId, type AppRow, type HandedApp, MyDesktopApps } from "../own.ts";
import {
	as,
	BY,
	giveRole,
	HOST,
	ICON,
	listed,
	makeComputer,
	makeDocument,
	makeHome,
	mine,
	pluginCopy,
	redeem,
	refusedWith,
	signedIn,
	startOf,
	sure,
	thisDevice,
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

/** Installs `name` for `who` on `machine`: document `thing`, or the project itself. */
function install(who: PiRoamPrincipal, machine: MachineId, name: string, thing?: string): Promise<HandedApp> {
	const args = { workspace: w.home, ...(thing && { thing: thing as never }), name, icon: ICON, machine };
	return sure((knowing) => mine(w, who, (apps, ctx) => apps.install({ ...args, ...(knowing && { knowing }) }, ctx)));
}

/** A new sign-in for `app` of the owner's. */
const renew = (app: AppId) =>
	sure((knowing) => mine(w, w.me, (apps, ctx) => apps.renew({ app, ...(knowing && { knowing }) }, ctx)));

/** What the stand-in launcher installed in `folder`: each app's files by its id. */
async function installed(folder: string, system: "windows" | "macos") {
	const root = join(folder, system === "windows" ? "Pi Apps/apps" : "Pi Apps");
	return existsSync(root) ? readdir(root) : [];
}

const appJsonOf = async (folder: string, app: string) =>
	JSON.parse(await readFile(join(folder, "Pi Apps/apps", app, "app.json"), "utf8")) as Record<string, string>;

/** Every file below `folder` with its text. */
async function everything(folder: string): Promise<string> {
	const names = await readdir(folder, { recursive: true, withFileTypes: true });
	const files = names.filter((entry) => entry.isFile() && !entry.parentPath.includes("Pi Apps"));
	return (await Promise.all(files.map((entry) => readFile(join(entry.parentPath, entry.name), "latin1")))).join("\n");
}

describe("on a Windows PC", () => {
	it("gives the launcher the app, its icon and its start, and leaves nothing else there", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Desk PC", "windows");
		const thing = await makeDocument(w, w.home, "Budget");
		const name = 'Müller\'s "家" 🦊 $(calc) %PATH%';
		const handed = await install(w.me, machine, `  ${name}\n`, thing);
		assert.deepEqual(handed, { kind: "installed", app: handed.app, computer: "Desk PC" });
		const { start, ...app } = await appJsonOf(folder, handed.app);
		const origin = `https://${HOST}`;
		assert.deepEqual(app, {
			v: 1,
			id: handed.app,
			name,
			url: `${origin}/at/w/${w.home}/t/${thing}?app=badlogic.desktop-apps.window`,
		});
		assert.match(start!, new RegExp(`^${origin}/_pi-roam/sign-in/desktop-app/#${handed.app}\\.[\\w-]{43}$`));
		const ico = await readFile(join(folder, "Pi Apps/apps", handed.app, "icon.ico"));
		assert.equal(ico.readUInt16LE(4), 5);

		const secret = startOf(start!).token.split(".")[1]!;
		assert.ok(!(await everything(folder)).includes(secret), "the secret is nowhere but in the installed app");
		const temporary = join(folder, "Users/Ann/AppData/Local/pi/badlogic.desktop-apps");
		assert.deepEqual(await readdir(temporary), [], "the folder it was installed from is gone");
		const [command] = (await readFile(join(folder, "commands.log"), "utf8")).trim().split("\n");
		const [flag, from, ...more] = JSON.parse(command!) as string[];
		assert.deepEqual([flag, more], ["--install", []], "no name, address or --open on the command line");
		assert.match(from!, /badlogic\.desktop-apps\/[0-9a-f-]{36}$/);
	});

	it("shows in its person's list alone, until it signs in and after", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "List PC", "windows");
		const ann = await person(w.server, { name: "Ann", in: [w.home], role: "editor" }, context);
		const bob = await person(w.server, { name: "Bob", in: [w.home], role: "editor" }, context);
		await signedIn(w, ann);
		const { app } = await install(ann, machine, "Home");
		const [row] = await listed(w, ann, (rows) => rows[0]?.state === "installed");
		const week = 7 * 24 * 60 * 60_000;
		assert.ok(
			row!.opensUntil > Date.now() + week - 60_000 && row!.opensUntil <= Date.now() + week,
			"a week to open it",
		);
		const expected: Partial<AppRow> = {
			...{ app, name: "Home", workspace: w.home, thing: null, system: "windows", computer: "List PC" },
			...{ connected: true, state: "installed", lastUsedAt: null, gone: false },
		};
		assert.deepEqual({ ...row, ...expected }, row);
		assert.deepEqual(await listed(w, bob), []);
		const { start } = await appJsonOf(folder, app);
		const { token } = startOf(start!);
		assert.ok(!JSON.stringify(row).includes(token.split(".")[1]!), "no secret in the list");
		assert.equal((await redeem(w, token)).status, 200);
		const [used] = await listed(w, ann, (rows) => rows[0]?.lastUsedAt !== null);
		assert.equal(used!.opensUntil, 0);
	});

	it("is taken off with Remove, its sign-in ended first", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Gone PC", "windows");
		const { app } = await install(w.me, machine, "Going");
		assert.deepEqual(await installed(folder, "windows"), [app]);
		assert.deepEqual(await mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "gone" });
		assert.deepEqual(await installed(folder, "windows"), []);
		const ran = (await readFile(join(folder, "commands.log"), "utf8")).trim().split("\n").at(-1)!;
		assert.deepEqual(JSON.parse(ran), ["--uninstall", app, "--known"], "the launcher has nothing to tell the Pi");
		await refusedWith(
			mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx)),
			"noSuchApp",
		);
	});

	it("is removed also when the person took it off the computer before", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Tidy PC", "windows");
		const { app } = await install(w.me, machine, "Tidy");
		await rm(join(folder, "Pi Apps"), { recursive: true });
		assert.deepEqual(await mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "gone" });
	});

	it("is signed out at once by Remove while the computer is off, and says that the icon stays", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Sleepy PC", "windows");
		const { app } = await install(w.me, machine, "Sleepy");
		const { start } = await appJsonOf(folder, app);
		await writeFile(join(folder, "full"), "");
		const { icon, why } = await mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx));
		assert.equal(icon, "there");
		assert.equal(why?.key, "launcherFailed");
		assert.equal((await redeem(w, startOf(start!).token)).status, 403);
		assert.ok(!(await listed(w, w.me)).some((row) => row.app === app));
	});

	it("gets a new sign-in in its place", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Again PC", "windows");
		const { app } = await install(w.me, machine, "Again");
		const first = startOf((await appJsonOf(folder, app)).start!);
		assert.equal((await renew(app)).kind, "installed");
		assert.deepEqual(await installed(folder, "windows"), [app], "the same app, not one more");
		const second = startOf((await appJsonOf(folder, app)).start!);
		assert.equal((await redeem(w, first.token)).status, 403, "the first start is replaced");
		assert.equal((await redeem(w, second.token)).status, 200);
	});
});

describe("on a Mac", () => {
	it("gives install.sh the bundle's files, the start apart, and leaves nothing else there", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Mac mini", "macos-15");
		const thing = await makeDocument(w, w.home, "Plan");
		const { app } = await install(w.me, machine, "Plan & <b>", thing);
		assert.deepEqual(await installed(folder, "macos"), [app]);
		const at = (name: string) => readFile(join(folder, "Pi Apps", app, name), "utf8");
		const json = await at("app.json");
		assert.ok(!json.includes("start"), "app.json never has the start on a Mac");
		const start = await at("start");
		assert.match(start, new RegExp(`^https://${HOST}/_pi-roam/sign-in/desktop-app/#${app}\\.[\\w-]{43}$`));
		assert.match(await at("Info.plist"), /Plan &#38; &#60;b&#62;/);
		assert.equal((await at("app.icns")).slice(0, 4), "icns");
		assert.equal(await at("pi-app"), "stand-in Mac launcher\n");
		assert.deepEqual(await readdir(join(folder, "Library/Caches/badlogic.desktop-apps")), []);
		assert.equal(
			await readFile(join(folder, "modes.log"), "utf8"),
			"drwx------\n",
			"nobody else could read the start",
		);
		assert.ok(!(await everything(folder)).includes(startOf(start).token.split(".")[1]!));
		assert.equal((await redeem(w, startOf(start).token)).status, 200);
		assert.deepEqual(await mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "gone" });
		assert.deepEqual(await installed(folder, "macos"), []);
		assert.ok((await readFile(join(folder, "commands.log"), "utf8")).endsWith(`uninstall ${app} --known\n`));
	});

	it("is refused for a macOS the launcher doesn't run on", async () => {
		const { machine } = await makeComputer(w, w.home, "Old Mac", "macos-12");
		await refusedWith(install(w.me, machine, "Old"), "tooOld");
	});
});

describe("what a computer runs", () => {
	const look = (machine: MachineId, who: PiRoamPrincipal = w.me) =>
		mine(w, who, async (apps, ctx) => {
			const { system, online } = await apps.computer({ workspace: w.home, machine }, ctx);
			return { system, online };
		});

	it("is looked at, and remembered for when it is off", async () => {
		const pc = await makeComputer(w, w.home, "Look PC", "windows");
		const mac = await makeComputer(w, w.home, "Look Mac", "macos-15");
		const box = await makeComputer(w, w.home, "Look box", "linux");
		assert.deepEqual(await look(pc.machine), { system: "windows", online: true });
		assert.deepEqual(await look(mac.machine), { system: "macos", online: true });
		assert.deepEqual(await look(box.machine), { system: "none", online: true });
		await refusedWith(install(w.me, box.machine, "No"), "notASystem");
	});

	it("is unknown for a phone that is off, and none once it answered", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "A phone", "linux");
		await writeFile(join(folder, "nosh"), "");
		await writeFile(join(folder, "offline"), "");
		assert.deepEqual(await look(machine), { system: null, online: false });
		await rm(join(folder, "offline"));
		assert.deepEqual(await look(machine), { system: "none", online: true });
		await writeFile(join(folder, "gone"), "radius: refused (unreachable)");
		assert.deepEqual(await look(machine), { system: "none", online: false }, "which leaves it out for good");
	});

	it("is known no longer to be on once it went away, though its connection was made", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Leaving PC", "windows");
		assert.deepEqual(await look(machine), { system: "windows", online: true });
		await writeFile(join(folder, "gone"), "radius: refused (unreachable)");
		assert.deepEqual(await look(machine), { system: "windows", online: false });
		await rm(join(folder, "gone"));
		assert.deepEqual(await look(machine), { system: "windows", online: true });
	});

	it("is unknown for one that was never on", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Never on", "windows");
		await writeFile(join(folder, "offline"), "");
		assert.deepEqual(await look(machine), { system: null, online: false });
		await refusedWith(install(w.me, machine, "No"), "unreachable");
		assert.ok(!(await listed(w, w.me)).some((row) => row.computer === "Never on"), "nothing is left of it");
	});
});

describe("who may", () => {
	it("a person with Use of the computer there: a Viewer and an outsider are refused", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Guarded PC", "windows");
		const viewer = await person(w.server, { name: "Vera", in: [w.home], role: "viewer" }, context);
		await refusedWith(install(viewer, machine, "No"), "noUse");
		await assert.rejects(
			mine(w, viewer, (apps, ctx) => apps.computer({ workspace: w.home, machine }, ctx)),
			/not available/,
		);
		const guest = await person(w.server, { name: "Gus" }, context);
		const thing = await makeDocument(w, w.home, "Shared");
		await giveRole(w, guest, "viewer", w.home, thing);
		await refusedWith(install(guest, machine, "No", thing), "notHere");
		assert.ok(!existsSync(join(folder, "commands.log")), "nothing ran there");
	});

	it("only for what they may read now", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Shut PC", "windows");
		const stranger = await person(w.server, { name: "Sam" }, context);
		const thing = await makeDocument(w, w.home, "Closed");
		await refusedWith(install(stranger, machine, "No", thing), "noTarget");
		await refusedWith(install(stranger, machine, "No"), "noTarget");
		await refusedWith(install(w.me, machine, "No", "00000000-0000-7000-8000-000000000000"), "noTarget");
		assert.ok(!existsSync(join(folder, "commands.log")));
	});

	it("a thing that is no computer is none", async () => {
		const thing = await makeDocument(w, w.home, "Not a PC");
		await refusedWith(install(w.me, thing as unknown as MachineId, "No"), "notHere");
	});

	it("nobody but people: the server and a session's agents are refused", async () => {
		const rejected = (who: PiRoamPrincipal) =>
			assert.rejects(
				mine(w, who, async (apps) => apps.apps.value),
				/people only/,
			);
		await rejected({ kind: "server" });
		await rejected({ kind: "worker", session: "0190b2c3-0000-7000-8000-000000000001" as never });
	});

	it("nobody touches another person's app", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Ann's PC", "windows");
		const mallory = await person(w.server, { name: "Mallory", in: [w.home], role: "admin" }, context);
		const { app } = await install(w.me, machine, "Mine");
		await refusedWith(
			mine(w, mallory, (apps, ctx) => apps.remove({ app }, ctx)),
			"noSuchApp",
		);
		await refusedWith(
			mine(w, mallory, (apps, ctx) => apps.renew({ app }, ctx)),
			"noSuchApp",
		);
		assert.deepEqual(await installed(folder, "windows"), [app]);
	});

	it("Use lost since: Remove signs it out and leaves the computer alone", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Lost PC", "windows");
		const ann = await person(w.server, { name: "Ann", in: [w.home], role: "editor" }, context);
		const { app } = await install(ann, machine, "Lost");
		await giveRole(w, ann, "viewer", w.home);
		const { icon, why } = await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx));
		assert.deepEqual([icon, why?.key], ["there", "noUse"]);
		assert.deepEqual(await installed(folder, "windows"), [app]);
	});
});

describe("bad input", () => {
	it("an icon that is none, a name that is none", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Input PC", "windows");
		const asked = (change: object) =>
			mine(w, w.me, (apps, ctx) =>
				apps.install({ workspace: w.home, name: "x", icon: ICON, machine, ...change }, ctx),
			);
		await refusedWith(asked({ icon: [...ICON].reverse() }), "pictureRefused");
		await refusedWith(asked({ icon: [] }), "pictureRefused");
		await refusedWith(asked({ icon: ICON.map(() => Buffer.from("MZ")) }), "pictureRefused");
		await refusedWith(asked({ name: " \u202e\n " }), "noName");
		await assert.rejects(asked({ icon: [...ICON, ...ICON] }));
		await assert.rejects(asked({ name: "x".repeat(2000) }));
		await assert.rejects(asked({ workspace: "../../etc" }));
		for (const app of ["../../../x", "a; rm -rf /", "$(id)12345678"])
			await assert.rejects(mine(w, w.me, (apps, ctx) => apps.remove({ app: app as AppId }, ctx)));
		assert.ok(!existsSync(join(folder, "commands.log")));
	});

	it("the largest pictures a page draws arrive", async () => {
		const { machine } = await makeComputer(w, w.home, "Photo PC", "windows");
		const { noisy } = await import("./noisy.ts");
		const icon = noisy();
		const bytes = icon.reduce((sum, { length }) => sum + length, 0);
		assert.ok(bytes > 750_000 && bytes <= 900_000, String(bytes));
		const args = { workspace: w.home, name: "Photo", icon, machine };
		const handed = await sure((knowing) =>
			mine(w, w.me, (apps, ctx) => apps.install({ ...args, ...(knowing && { knowing }) }, ctx)),
		);
		assert.equal(handed.kind, "installed");
	});
});

describe("when it fails", () => {
	const failing = async (name: string, behaves: string) => {
		const at = await makeComputer(w, w.home, name, "windows");
		await writeFile(join(at.folder, "behaves"), behaves);
		return at;
	};
	const leftOf = async (name: string) => (await listed(w, w.me)).filter((row) => row.computer === name);

	it("says the launcher's own words and keeps nothing", async () => {
		const { machine } = await failing("Full PC", "refuses");
		await assert.rejects(install(w.me, machine, "x"), /The disk is full \(C:\)/);
		assert.deepEqual(await leftOf("Full PC"), []);
	});

	it("says what else the launcher wrote, or its exit code", async () => {
		await assert.rejects(install(w.me, (await failing("Chatty PC", "chatters")).machine, "x"), /Access is denied/);
		await assert.rejects(install(w.me, (await failing("Silent PC", "silent")).machine, "x"), /exit code 3/);
	});

	it("never says the secret, whatever the launcher answers", async () => {
		const { machine, folder } = await failing("Leaky PC", "leaks");
		await assert.rejects(install(w.me, machine, "x"), (error: Error) => {
			assert.match(error.message, /Bad file/);
			assert.doesNotMatch(JSON.stringify(error) + error.message, /#[a-z0-9]+\.[\w-]{43}/);
			return true;
		});
		assert.doesNotMatch(await everything(folder), /[\w-]{43}/);
	});

	it("keeps nothing when the files don't fit, there or in the list", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Small PC", "windows");
		await writeFile(join(folder, "full"), "");
		await assert.rejects(install(w.me, machine, "x"), /no space left/);
		assert.deepEqual(await leftOf("Small PC"), []);
		assert.deepEqual(await readdir(join(folder, "Users/Ann/AppData/Local/pi/badlogic.desktop-apps")), []);
	});

	it("keeps the app to try again or remove when the connection ends before the answer", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Cut PC", "windows");
		await writeFile(join(folder, "cut"), "");
		await refusedWith(install(w.me, machine, "Cut"), "unsure");
		const [row] = await leftOf("Cut PC");
		assert.equal(row!.state, "unsure");
		await rm(join(folder, "cut"));
		await renew(row!.app);
		assert.deepEqual(await installed(folder, "windows"), [row!.app]);
		assert.equal((await leftOf("Cut PC"))[0]!.state, "installed");
	});

	it("does one thing to an app at a time; Remove waits for it, so nothing is put back", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Busy PC", "windows");
		const { app } = await install(w.me, machine, "Busy");
		const asked = await mine(w, w.me, (apps, ctx) => apps.renew({ app }, ctx));
		const knowing = asked.kind === "asks" ? asked.users.key : "";
		const [first, second, removed] = await mine(w, w.me, (apps, ctx) =>
			Promise.allSettled([
				apps.renew({ app, knowing }, ctx),
				apps.renew({ app, knowing }, ctx),
				apps.remove({ app }, ctx),
			]),
		);
		assert.ok(second!.status === "rejected");
		assert.match(JSON.stringify(second!.reason), /"busy"/);
		assert.ok(first!.status === "fulfilled" || first!.status === "rejected");
		assert.deepEqual(removed, { status: "fulfilled", value: { icon: "gone" } });
		assert.deepEqual(await installed(folder, "windows"), []);
	});

	it("waits with Remove for an install that is under way, then takes off what it put there", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Slow PC", "windows");
		const { app } = await install(w.me, machine, "Slow");
		await writeFile(join(folder, "hangs"), "");
		const renewing = renew(app).catch(() => undefined);
		await listed(w, w.me, (rows) => rows.some((row) => row.app === app && row.state === "installing"));
		const removing = mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx));
		await listed(w, w.me, (rows) => !rows.some((row) => row.app === app));
		await rm(join(folder, "hangs"));
		await renewing;
		assert.deepEqual(await removing, { icon: "gone" });
		assert.deepEqual(await installed(folder, "windows"), []);
	});

	it("removes an app whose computer stops answering at once: its sign-in ends before the computer is waited for", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Stuck PC", "windows");
		const { app } = await install(w.me, machine, "Stuck");
		const { token } = startOf((await appJsonOf(folder, app)).start!);
		const signIn = (await redeem(w, token)).token!;
		await writeFile(join(folder, "hangs"), "");
		const removing = mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx));
		try {
			for (let left = 1000; (await whoIs(w, signIn)) !== null; left--) {
				assert.ok(left > 0, "it is signed out while the computer says nothing");
				await new Promise((resolve) => setTimeout(resolve, 5));
			}
			assert.ok(!(await listed(w, w.me)).some((row) => row.app === app));
		} finally {
			await rm(join(folder, "hangs"));
		}
		assert.deepEqual(await removing, { icon: "gone" });
	});
});

describe("a computer others use too", () => {
	const place = async () => {
		const { home } = await makeHome(w.server);
		return { home, ...(await makeComputer(w, home, "Shared PC", "windows")) };
	};
	const ask = (home: WorkspaceId, machine: MachineId, knowing?: string) =>
		mine(w, w.me, (apps, ctx) =>
			apps.install({ workspace: home, name: "x", icon: ICON, machine, ...(knowing && { knowing }) }, ctx),
		);

	it("gets no app until the person said yes to just these others, by name; a new one is asked about again", async () => {
		const { home, machine, folder } = await place();
		await person(w.server, { name: "Ann", in: [home], role: "editor" }, context);
		const asks = await ask(home, machine);
		assert.ok(asks.kind === "asks");
		assert.deepEqual(
			[asks.computer, asks.users.who, asks.users.names, asks.users.more],
			["Shared PC", "others", ["Ann"], 0],
		);
		for (const knowing of ["", "yes", "unknown"])
			assert.equal((await ask(home, machine, knowing)).kind, "asks", "a yes to nobody in particular is none");
		assert.ok(!existsSync(join(folder, "commands.log")), "nothing was put there");
		assert.ok(!(await listed(w, w.me)).some((row) => row.workspace === home));

		await person(w.server, { name: "Ben", in: [home], role: "editor" }, context);
		const again = await ask(home, machine, asks.users.key);
		assert.ok(again.kind === "asks");
		assert.deepEqual(again.users.names, ["Ann", "Ben"]);
		const { kind } = await ask(home, machine, again.users.key);
		assert.equal(kind, "installed");
	});

	it("is asked about for a new sign-in too", async () => {
		const { home, machine } = await place();
		const handed = await ask(home, machine);
		assert.ok(handed.kind === "installed");
		await person(w.server, { name: "Ann", in: [home], role: "editor" }, context);
		const asks = await mine(w, w.me, (apps, ctx) => apps.renew({ app: handed.app }, ctx));
		assert.equal(asks.kind, "asks");
	});

	it("names nobody the person doesn't meet there: only how many", async () => {
		const { home, machine } = await place();
		const ann = await signedIn(w, await person(w.server, { name: "Ann", in: [home], role: "editor" }, context));
		const chat = await w.server.host.root(async (ctx) => {
			const args = { workspace: home, name: "Chat", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		await person(w.server, { name: "Zed", in: [chat], role: "editor" }, context);
		const asks = await mine(w, ann, (apps, ctx) =>
			apps.install({ workspace: home, name: "x", icon: ICON, machine }, ctx),
		);
		assert.ok(asks.kind === "asks");
		assert.deepEqual([asks.users.names, asks.users.more], [[w.me.name], 1]);
	});

	it("is taken for one others use when it can't be told", async (t: TestContext) => {
		const { home, machine, folder } = await place();
		const ann = await person(w.server, { name: "Ann", in: [home], role: "editor" }, context);
		// The look puts who it found in a set: it breaks there.
		const { add } = Set.prototype;
		t.mock.method(Set.prototype, "add", function (this: Set<unknown>, value: unknown) {
			if (value === ann.person && new Error().stack!.includes(" ask ")) throw new Error("a look that breaks");
			return add.call(this, value);
		});
		const asks = await ask(home, machine);
		assert.ok(asks.kind === "asks");
		assert.deepEqual(asks.users, { who: "unknown", names: [], more: 0, key: "unknown" });
		assert.ok(!existsSync(join(folder, "commands.log")));
		assert.equal((await ask(home, machine, "unknown")).kind, "installed");
	});

	it("is said beside what a computer runs; with only the person's own agents there it is no question", async () => {
		const { home, machine } = await place();
		const look = () => mine(w, w.me, (apps, ctx) => apps.computer({ workspace: home, machine }, ctx));
		assert.equal((await look()).users?.who, "agents");
		assert.equal((await ask(home, machine)).kind, "installed");
		await person(w.server, { name: "Ann", in: [home], role: "editor" }, context);
		assert.equal((await look()).users?.who, "others");
	});
});

it("a person has 100 apps at most, on computers and downloads together", async () => {
	const { machine } = await makeComputer(w, w.home, "Last PC", "windows");
	const ann = await person(w.server, { name: "Ann", in: [w.home], role: "editor" }, context);
	const args = { workspace: w.home, name: "x", icon: ICON };
	const download = () => mine(w, ann, (apps, ctx) => apps.download({ ...args, system: "macos" }, ctx));
	const made = await Promise.allSettled(Array.from({ length: 105 }, download));
	assert.equal(made.filter(({ status }) => status === "fulfilled").length, 100, "also when asked for all at once");
	await refusedWith(download(), "tooMany");
	await refusedWith(install(ann, machine, "x"), "tooMany");
	const [{ app }] = (await listed(w, ann, (rows) => rows.length === 100)) as [AppRow];
	await mine(w, ann, (apps, ctx) => apps.remove({ app }, ctx));
	assert.equal((await download()).kind, "macos");
});

describe("a computer that went away after the list was read", () => {
	const RADIUS = "radius: refused (unreachable)";
	/** What the person reads of a refusal, in both languages: no word of the connection. */
	const said = async (work: Promise<unknown>, name: string) => {
		const error = await work.then(
			() => assert.fail("it is refused"),
			(error: { details: { message: MessageData } }) => error,
		);
		const { key, params } = error.details.message;
		assert.deepEqual([key, params], ["unreachable", [name]]);
	};

	for (const [plays, name] of [
		["windows", "Away PC"],
		["macos-15", "Away Mac"],
	] as const)
		it(`is said to be away, before the install and in the middle of it, and leaves no app: ${plays}`, async () => {
			const { machine, folder } = await makeComputer(w, w.home, name, plays);
			await mine(w, w.me, (apps, ctx) => apps.computer({ workspace: w.home, machine }, ctx));
			await writeFile(join(folder, "gone"), RADIUS);
			await said(install(w.me, machine, "x"), name);
			await rm(join(folder, "gone"));
			await writeFile(join(folder, "leaves"), RADIUS);
			await said(install(w.me, machine, "x"), name);
			assert.ok(!(await listed(w, w.me)).some((row) => row.computer === name));
		});

	it("is said so for a new sign-in and for Remove, which signs the app out all the same", async () => {
		const { machine, folder } = await makeComputer(w, w.home, "Later away", "windows");
		const { app } = await install(w.me, machine, "x");
		await writeFile(join(folder, "gone"), RADIUS);
		await said(renew(app), "Later away");
		const { icon, why } = await mine(w, w.me, (apps, ctx) => apps.remove({ app }, ctx));
		assert.deepEqual([icon, why?.key, why?.params], ["there", "unreachable", ["Later away"]]);
	});
});

describe("the Pi's own computer", () => {
	it("is no Windows PC or Mac here: this machine is Linux, and says so", async () => {
		const machine = await thisDevice(w.server);
		assert.deepEqual(await mine(w, w.me, (apps, ctx) => apps.computer({ workspace: w.home, machine }, ctx)), {
			system: "none",
			online: true,
		});
	});
});

it("keeps people's apps apart from a relay's page: a connection the Pi's own host name didn't bring gets the public one", async () => {
	const { machine, folder } = await makeComputer(w, w.home, "Local PC", "windows");
	const args = { workspace: w.home, name: "x", icon: ICON, machine };
	const { app } = await sure((knowing) =>
		as(w, w.me, async (ctx) =>
			(await ctx.get(MyDesktopApps, {})).install({ ...args, ...(knowing && { knowing }) }, ctx),
		),
	);
	assert.match((await appJsonOf(folder, app)).url!, new RegExp(`^https://${HOST}/`));
});
