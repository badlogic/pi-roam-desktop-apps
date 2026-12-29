// Removing an app (docs/design.md, "Removing"): from its menu, by uninstall.sh, and what is cleared of apps that went by
// way of the Trash.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { appsOf, bundleId, dataOf, never, newId, pids, quit, screenshot, sh, temp, tool, ui, uninstall, uninstallAndTell, until } from "./lib.mjs";
import { leftovers, open, other, pi, start, test } from "./screen.mjs";

const REMOVED = "/_pi-roam/sign-in/desktop-app/removed";
const texts = (id) => ui(id, "get value of static texts of windows as string");
/** Chooses Remove This App in the menu, and the button in its question. */
async function remove(app, name, button = "Remove") {
	ui(app.id, "set frontmost to true");
	// The menu's click answers only once the question is gone.
	execFile("osascript", ["-e", `tell application "System Events" to tell (first process whose bundle identifier is "${bundleId(app.id)}") to click menu item "Remove This App…" of menu 1 of menu bar item "${name}" of menu bar 1`]);
	const text = await until("the question", () => /Remove “/.test(texts(app.id)) && texts(app.id));
	if (button) ui(app.id, `click button "${button}" of (first window whose subrole is "AXDialog")`);
	return text;
}
const gone = (app) => !existsSync(app.path) && pids(app.id).length === 0 && !existsSync(dataOf(app.id));
/** The process that says the last word of an app that is gone, and what it says. */
const speaker = () => sh("pgrep", "-f", "/pi-app --say").out.trim().split("\n").at(-1);
const said = () => (speaker() ? tool("texts", speaker()) : "");
const signedIn = async (secret, more = {}) => {
	pi.open = false;
	pi.removed = [];
	return start({ start: pi.start(secret), ...more });
};

test("Remove This App asks once, tells the Pi, and leaves nothing", async () => {
	const app = await signedIn("goodbye", { name: "Weg & damit" });
	await remove(app, "Weg & damit", "Cancel");
	await never("removed", () => !existsSync(app.path) || pids(app.id).length === 0 || pi.count(REMOVED) > 0);
	const text = await remove(app, "Weg & damit", null);
	assert.match(text, /Weg & damit is removed from this Mac\. What you made in it stays on your Pi\./);
	screenshot("remove");
	const [session] = pi.signedIn;
	ui(app.id, 'click button "Remove" of (first window whose subrole is "AXDialog")');
	await until("removed", () => gone(app));
	assert.equal(pi.removed.length, 1, "the Pi ended this sign-in");
	assert.ok(session && !pi.signedIn.has(pi.removed[0]));
	await until("nothing left", () => leftovers(app.id).length === 0);
	await never("a last word", () => speaker(), 2000);
});

test("the Pi can't be told: the app goes all the same, and says so", async () => {
	const cases = {
		"no answer": () => { pi.pages[REMOVED] = () => {}; },
		"an error": () => { pi.status = 500; },
		"it says no": () => { pi.signedIn.clear(); },
		"it sends elsewhere": () => { pi.pages[REMOVED] = (send) => send(302, "text/plain", "", { location: `${other.origin}/elsewhere` }); },
	};
	for (const [what, prepare] of Object.entries(cases)) {
		const app = await signedIn(`untold${what.length}`);
		// The stand-in answers its own pages before those of a test: this one goes before them.
		pi.first = what === "no answer" || what === "it sends elsewhere" ? REMOVED : undefined;
		prepare();
		const asked = Date.now();
		await remove(app, "Budget");
		await until(`removed: ${what}`, () => gone(app), 14000);
		console.log(`${what}: gone after ${Date.now() - asked} ms`);
		const last = await until(`the last word (${sh("pgrep", "-fl", "--", "--say").out.trim()})`, () => said());
		assert.match(last, /“Budget” is removed from this Mac[^]*could not be told[^]*may still be listed in Your apps/);
		if (what === "no answer") screenshot("not-told");
		await until("the last word read", () => {
			if (!speaker()) return true;
			const [x, y, w, h] = tool("find", speaker(), "OK").split(" ").map(Number);
			tool("click", x + w / 2, y + h / 2);
			return false;
		});
		delete pi.pages[REMOVED];
		Object.assign(pi, { status: 0, first: undefined });
		await until("nothing left", () => leftovers(app.id).length === 0);
	}
	assert.equal(other.requests.filter((r) => r.path === "/elsewhere").length, 0);
});

test("uninstall.sh tells the Pi with the app's sign-in, unless it is known", async () => {
	for (const runs of [true, false]) {
		const app = await signedIn(`script${runs}`);
		if (!runs) await quit(app.id);
		const done = await uninstallAndTell(app.id);
		assert.deepEqual(done.json, { ok: true, app: app.path, told: true }, `while it ${runs ? "runs" : "does not run"}: ${done.stderr}`);
		assert.equal(pi.removed.length, 1);
		assert.ok(gone(app));
		await until("nothing left", () => leftovers(app.id).length === 0);
	}
	const app = await signedIn("known");
	const from = pi.requests.length;
	assert.deepEqual((await uninstall(app.id)).json, { ok: true, app: app.path });
	assert.equal(pi.count(REMOVED, from), 0);
	// Never opened: there is no sign-in to end.
	const never = await start({ open: false });
	assert.deepEqual((await uninstallAndTell(never.id)).json, { ok: true, app: never.path, told: false });
	// No Pi at all.
	const lost = await start({ open: false, url: "https://pi.invalid/x" });
	assert.deepEqual((await uninstallAndTell(lost.id)).json, { ok: true, app: lost.path, told: false });
	assert.deepEqual((await uninstallAndTell(newId())).json, { ok: true, app: null, told: false });
});

// ---- the Trash

const trash = (app) => {
	const done = sh("osascript", "-e", `tell application "Finder" to delete (POSIX file "${app.path}" as alias)`);
	assert.equal(done.code, 0, done.out);
	assert.ok(!existsSync(app.path));
};
const webData = (id) => join(homedir(), "Library/WebKit", bundleId(id));
/** An app that ran once and has data of its own. */
const used = async (name) => {
	const app = await start({ name });
	await quit(app.id);
	await until("gone", () => !pi.isUp());
	assert.ok(existsSync(webData(app.id)));
	return app;
};
/** Starts an app, which sweeps, and waits until that is done; gives what it says of each. */
const sweep = async (by) => {
	const run = spawn(join(by.path, "Contents/MacOS/pi-app"), { stdio: ["ignore", "ignore", "pipe"] });
	let text = "";
	run.stderr.on("data", (part) => (text += part));
	const started = Date.now();
	await until("the page", () => pi.isUp());
	await until("the sweep's end", () => /The sweep is done/.test(text), 30000);
	console.log(`swept in ${Date.now() - started} ms: ${text.split("\n").filter((line) => line.startsWith("What is left")).join("; ")}`);
	await quit(by.id);
	await until("gone", () => !pi.isUp());
	return text;
};

test("what is left of an app goes once it left the Trash, not before", async () => {
	const by = await used("Sweeper");
	const app = await used("Trashed");
	trash(app);
	await sweep(by);
	assert.ok(existsSync(dataOf(app.id)) && existsSync(webData(app.id)), "in the Trash it may come back");
	// Put back: it is as it was.
	const inTrash = join(homedir(), ".Trash", "Trashed.app");
	assert.ok(existsSync(inTrash), "the test sees the Trash");
	renameSync(inTrash, app.path);
	await sweep(by);
	assert.ok(existsSync(webData(app.id)));
	trash(app);
	rmSync(inTrash, { recursive: true });
	await sweep(by);
	await until("swept", () => leftovers(app.id).length === 0);
	assert.ok(existsSync(by.path) && existsSync(webData(by.id)), "its own is safe");
	// An install clears too.
	const second = await used("Second");
	rmSync(second.path, { recursive: true });
	await start({ name: "Third", open: false });
	assert.deepEqual(leftovers(second.id), []);
});

test("an app that is still somewhere keeps its data", async () => {
	const by = await used("Sweeper");
	const renamed = await used("Renamed");
	renameSync(renamed.path, join(appsOf(), "Anders ü.app"));
	const moved = await used("Moved");
	const at = `/Applications/${moved.id}.app`;
	renameSync(moved.path, at);
	const deep = await used("Deep");
	const folder = join(temp(), "a\nfolder");
	mkdirSync(folder);
	renameSync(deep.path, join(folder, "x.app"));
	// A copy has another number on the disk; macOS knows it once the Finder showed it.
	const copied = await used("Copied");
	const copy = `/Applications/${copied.id}.app`;
	cpSync(copied.path, copy, { recursive: true });
	rmSync(copied.path, { recursive: true });
	sh("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", "-f", copy);
	const says = await sweep(by);
	assert.match(says, new RegExp(`${copied.id}: kept, there is another copy`));
	assert.ok(existsSync(webData(copied.id)));
	rmSync(copy, { recursive: true });
	for (const app of [renamed, moved, deep]) assert.ok(existsSync(webData(app.id)) && existsSync(dataOf(app.id)), app.path);
	// Started from its new place, it is found there by an uninstall and an install.
	for (const [app, path] of [[moved, at], [deep, join(folder, "x.app")]]) {
		sh("open", path);
		await until("the page", () => pi.isUp());
		await until("its new place", () => readFileSync(join(dataOf(app.id), "place"), "utf8").endsWith(path));
		await quit(app.id);
		await until("gone", () => !pi.isUp());
	}
	assert.equal((await uninstall(moved.id)).json.app, at);
	assert.ok(!existsSync(at));
	const again = await start({ id: deep.id, name: "Deep", open: false });
	assert.ok(existsSync(again.path) && !existsSync(join(folder, "x.app")), "an install replaces it where it was");
});

test("an app on a disk that is not here keeps its data", async () => {
	const by = await used("Sweeper");
	const app = await used("Abroad");
	const image = join(temp(), "disk");
	assert.equal(sh("hdiutil", "create", "-size", "30m", "-fs", "APFS", "-volname", "PiAbroad", image).code, 0);
	const attach = () => assert.equal(sh("hdiutil", "attach", `${image}.dmg`, "-nobrowse").code, 0);
	const detach = () => until("detached", () => sh("hdiutil", "detach", "/Volumes/PiAbroad", "-force").code === 0);
	attach();
	try {
		const there = "/Volumes/PiAbroad/Abroad.app";
		cpSync(app.path, there, { recursive: true });
		rmSync(app.path, { recursive: true });
		sh("open", there);
		await until("the page", () => pi.isUp());
		await until("its new place", () => readFileSync(join(dataOf(app.id), "place"), "utf8").endsWith(there));
		await quit(app.id);
		await until("gone", () => !pi.isUp());
		await detach();
		await sweep(by);
		assert.ok(existsSync(webData(app.id)), "its disk is away");
		attach();
		await sweep(by);
		assert.ok(existsSync(webData(app.id)), "its disk is back");
		rmSync(there, { recursive: true });
		await sweep(by);
		await until("swept", () => leftovers(app.id).length === 0);
	} finally {
		sh("hdiutil", "detach", "/Volumes/PiAbroad", "-force");
	}
});

test("the sweep touches nothing it does not know", async () => {
	const root = join(dataOf("x"), "..");
	const by = await used("Sweeper");
	const place = readFileSync(join(dataOf(by.id), "place"), "utf8").split("\n");
	const mine = {
		"Not an id": place.join("\n"), "UPPERCASEID": `${place[0]}\n1\n/nowhere`, short: `${place[0]}\n1\n/nowhere`, ["a".repeat(33)]: `${place[0]}\n1\n/nowhere`,
		// Ids, but with no note of a place, or one that says nothing.
		nonoteatall: undefined, emptynoteee: "", halfanoteee: `${place[0]}\n`, notanumberr: `${place[0]}\nx\n/nowhere`, nopathhhhhh: `${place[0]}\n1\nnowhere`,
		unknowndisk: `00000000-0000-0000-0000-000000000000\n1\n/nowhere`,
	};
	for (const [name, text] of Object.entries(mine)) {
		mkdirSync(join(root, name), { recursive: true });
		writeFileSync(join(root, name, "keep"), "x");
		if (text !== undefined) writeFileSync(join(root, name, "place"), text);
	}
	// This one is an app's that is gone; the next only points at someone's folder.
	mkdirSync(join(root, "reallygone1"));
	writeFileSync(join(root, "reallygone1/place"), `${place[0]}\n99999999999\n/nowhere/x.app`);
	const folder = temp();
	writeFileSync(join(folder, "keep"), "x");
	writeFileSync(join(folder, "place"), `${place[0]}\n99999999999\n/nowhere/x.app`);
	sh("ln", "-s", folder, join(root, "alinkaswell"));
	// It runs, though its bundle is gone.
	const running = await start({ name: "Running" });
	rmSync(running.path, { recursive: true });
	const third = await start({ name: "Third", open: false });
	assert.ok(!existsSync(join(root, "reallygone1")), "the sweep ran");
	for (const name of Object.keys(mine)) assert.ok(existsSync(join(root, name, "keep")), name);
	assert.ok(existsSync(join(folder, "keep")), "never through a link");
	assert.ok(existsSync(dataOf(running.id)) && pids(running.id).length === 1, "an app that runs");
	// It can't be asked by its id: macOS finds no app of it any more.
	process.kill(pids(running.id)[0], "SIGTERM");
	await until("ended", () => pids(running.id).length === 0 && !pi.isUp());
	await sweep(by);
	await until("swept", () => leftovers(running.id).length === 0);
	for (const name of Object.keys(mine)) rmSync(join(root, name), { recursive: true });
	assert.ok(statSync(third.path).isDirectory());
});
