// Removing: Windows' list of installed apps, the dialog, telling the Pi, cut off half way.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { alive, app, appFolder, ask, cleanUp, closed, command, dialogOf, entryOf, folders, hashOf, installed, launchers, leftovers, logging, newId, obj, opened, packed, pressIn, probe, processes, root, serve, shipped, sleep, startMenu, textIn, uninstall, until, windowsOf, work } from "./lib.mjs";

const servers = [];
const server = async (...args) => { const s = await serve(...args); servers.push(s); return s; };
afterEach(async () => {
	await cleanUp();
	for (const s of servers.splice(0)) await s.stop();
});
after(() => assert.deepEqual(leftovers(), []));

const page = "/_pi-roam/sign-in/desktop-app/removed";
const launcherOf = (id) => join(root, "launcher", JSON.parse(readFileSync(join(appFolder(id), "install.json"), "utf8")).launcher, "pi-app.exe");
// A Pi as far as this needs it: it signs the app's browser in, and ends that sign-in when the removed page says so.
async function pi(more = {}) {
	const ended = [];
	const s = await server({
		"/at/x": "<script>localStorage.token ??= 'signed-in'</script>the app",
		[page]: (req, res) => {
			if (req.method === "GET") return res.writeHead(200, { "content-type": "text/html" }).end(`<script>const t = localStorage.token; if (t) fetch("", { method: "POST", headers: { authorization: t } }).then((r) => { location.hash = r.ok ? "done" : "failed"; }); else location.hash = "failed";</script>`);
			ended.push(req.headers.authorization);
			res.writeHead(ended.length === 1 ? 200 : 403).end();
		},
		...more,
	});
	return { ...s, ended };
}
async function used(s, more = {}) {
	const a = app({ url: `${s.base}/at/x`, ...more });
	await installed(a);
	const { page: view } = await opened(a.id, { debug: true });
	await view.is("/at/x");
	return a;
}
const gone = (id) => { assert.ok(!existsSync(appFolder(id)) && !existsSync(join(root, "apps", `.${id}`))); assert.equal(windowsOf(id).length, 0); assert.equal(entryOf(id), null); assert.deepEqual(leftovers(), []); };

test("Windows' list of installed apps has the app, as it is named, until it is removed", async () => {
	const a = app({ name: "PiTest Bücher 漢 👩‍💻" });
	await installed(a);
	const launcher = join(root, "launcher", hashOf(shipped), "pi-app.exe"), folder = appFolder(a.id);
	const want = { DisplayName: a.name, DisplayIcon: join(folder, "icon.ico"), Publisher: "Pi Apps", InstallLocation: folder, UninstallString: `"${launcher}" --remove ${a.id}`, QuietUninstallString: `"${launcher}" --uninstall ${a.id}`, NoModify: 1, NoRepair: 1 };
	assert.deepEqual(entryOf(a.id), want);
	await installed({ ...a, name: "PiTest New name" }, { exe: logging });
	const changed = entryOf(a.id);
	assert.equal(changed.DisplayName, "PiTest New name");
	assert.ok(changed.UninstallString.includes(hashOf(logging)));
	// Someone cleaned the registry: installing again brings it back.
	execFileSync("reg", ["delete", `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PiApps.${a.id}`, "/f"]);
	await installed({ ...a, name: "PiTest New name" }, { exe: logging });
	assert.deepEqual(entryOf(a.id), changed);
	await uninstall(a.id);
	assert.equal(entryOf(a.id), null);
});

test("--uninstall tells the Pi with the app's own sign-in; --known does not", async () => {
	const s = await pi();
	const a = await used(s);
	const answer = await uninstall(a.id);
	assert.deepEqual([answer.code, answer.ok], [0, true]);
	assert.deepEqual(s.ended, ["signed-in"]);
	gone(a.id);
	const b = await used(s), before = s.hits(page);
	assert.equal((await uninstall(b.id, shipped, "--known")).ok, true);
	assert.equal(s.hits(page), before);
	gone(b.id);
	const never = app({ url: `${s.base}/at/x` });
	await installed(never);
	await uninstall(never.id);
	assert.equal(s.hits(page), before, "never opened: no sign-in to end");
	for (const args of [["--known", never.id], [never.id, "--other"], [never.id, "--known", "x"]]) assert.equal((await command(shipped, "--uninstall", ...args)).ok, false);
});

test("a Pi that is away or silent, or leads elsewhere, holds a removal up for a few seconds at most", async () => {
	const other = await server({ "*": "<script>location.hash = 'done'</script>" });
	const cases = { silent: () => {}, "leads elsewhere": (_, res) => res.writeHead(302, { location: `http://localhost:${other.port}${page}` }).end(), "an error": (_, res) => res.writeHead(500).end("no"), away: null };
	for (const [what, answer] of [...Object.entries(cases), ...Array.from({ length: 6 }, () => ["leads elsewhere", cases["leads elsewhere"]])]) {
		const s = await pi(answer ? { [page]: answer } : {});
		const a = await used(s);
		await closed(a.id);
		if (!answer) await s.stop();
		const begun = Date.now(), { ok, error } = await uninstall(a.id);
		console.log(`${what}: ${Date.now() - begun} ms`);
		assert.deepEqual([ok, error], [true, undefined], what);
		assert.ok(Date.now() - begun < 12000, what);
		gone(a.id);
	}
	assert.equal(other.requests.length, 0);
});

test("--remove asks; Cancel keeps the app, Remove takes it and its launcher, and the Pi knows", async () => {
	const s = await pi();
	const a = await used(s, { name: "PiTest Übrig" }), exe = launcherOf(a.id);
	const cancelled = ask("launch", 4, exe, "--remove", a.id).pid;
	let box = await until("the question", () => dialogOf(cancelled));
	const words = textIn(box);
	assert.match(words, /Remove "PiTest Übrig"\?/);
	assert.match(words, /PiTest Übrig is removed from this computer\. What you made in it stays on your Pi\./);
	pressIn(box, "Cancel");
	await until("its end", () => !alive(cancelled));
	assert.ok(windowsOf(a.id).length && existsSync(appFolder(a.id)) && entryOf(a.id));
	// As Settings does it: the very command in the list.
	const [, program, args] = /^"([^"]+)" (.*)$/.exec(entryOf(a.id).UninstallString);
	const { pid } = ask("launch", 4, program, ...args.split(" "));
	box = await until("the question", () => dialogOf(pid));
	pressIn(box, "Remove");
	await until("its end", () => !alive(pid), 30000);
	assert.deepEqual(s.ended, ["signed-in"], "no further words: the Pi was told");
	gone(a.id);
	await until("the launcher and its folders gone", () => !launchers().includes(hashOf(shipped)), 10000);
	await until("the copy's file gone", () => !readdirSync(tmpdir()).some((n) => /^pia.*\.tmp$/i.test(n)));
});

test("--remove without the Pi says that it may still be listed there, and removes all the same", async () => {
	const s = await pi();
	const a = await used(s), exe = launcherOf(a.id);
	await closed(a.id);
	await s.stop();
	const { pid } = ask("launch", 4, exe, "--remove", a.id);
	pressIn(await until("the question", () => dialogOf(pid)), "Remove");
	const box = await until("the words", () => { const d = dialogOf(pid); return d && textIn(d).includes("may still be listed in Your apps on your Pi") ? d : null; }, 30000);
	gone(a.id);
	pressIn(box, "OK");
	await until("its end", () => !alive(pid));
});

test("Remove this app... in the window's menu", async () => {
	const s = await pi();
	const a = await used(s), [window] = windowsOf(a.id);
	const choose = async (button) => {
		probe("post", window.hwnd, 0x112, 0x10);
		const box = await until("the question", () => dialogOf(window.pid));
		assert.match(textIn(box), /Remove "PiTest Budget"\?/);
		pressIn(box, button);
	};
	await choose("Cancel");
	await sleep(500);
	assert.ok(windowsOf(a.id).length && existsSync(appFolder(a.id)));
	await choose("Remove");
	await until("its end", () => !alive(window.pid), 30000);
	assert.deepEqual(s.ended, ["signed-in"]);
	gone(a.id);
	await until("the launcher gone", () => !launchers().includes(hashOf(shipped)), 10000);
});

test("two removals at once: both end well", async () => {
	const s = await pi();
	const a = await used(s), exe = launcherOf(a.id);
	const pids = [1, 2].map(() => ask("launch", 4, exe, "--remove", a.id).pid);
	for (const pid of pids) pressIn(await until("a question", () => dialogOf(pid)), "Remove");
	await until("both end", () => pids.every((p) => !alive(p)), 40000);
	assert.equal(s.ended.length, 1);
	gone(a.id);
	const b = await used(s);
	const answers = await Promise.all([1, 2, 3].map(() => uninstall(b.id)));
	assert.deepEqual(answers.map((x) => x.error), [undefined, undefined, undefined]);
	assert.deepEqual(answers.map((x) => x.shortcuts.length).sort(), [0, 0, 2]);
	gone(b.id);
});

test("a removal cut off at any moment: the list still has the app, and the next one finishes", async () => {
	const s = await pi();
	for (const wait of [0, 40, 150, 300, 400, 450, 500, 550, 600, 650, 700, 900]) {
		const a = await used(s);
		await closed(a.id);
		const child = spawn(shipped, ["--uninstall", a.id], { stdio: "ignore" });
		const ended = new Promise((done) => child.on("exit", done));
		await sleep(wait);
		child.kill("SIGKILL");
		await ended;
		const entry = entryOf(a.id), left = leftovers().filter((p) => !p.startsWith("PiApps"));
		if (left.length) {
			assert.ok(entry, `cut off after ${wait} ms: files are left but no entry`);
			assert.ok(existsSync(/^"([^"]+)"/.exec(entry.UninstallString)[1]), "its program is there");
		}
		if (entry) {
			const { pid } = ask("launch", 4, shipped, "--remove", a.id);
			const box = await until("the question", () => dialogOf(pid));
			assert.match(textIn(box), /Remove "PiTest Budget"\?/, "it still has its name");
			pressIn(box, "Remove");
			await until("its end", () => { const d = dialogOf(pid); if (d && textIn(d).includes("may still be listed")) pressIn(d, "OK"); return !alive(pid); }, 30000);
		}
		console.log(`cut off after ${wait} ms: ${left.length} things left, entry ${!!entry}`);
		gone(a.id);
	}
});

test("a half-removed app keeps its launcher and its name", async () => {
	const a = app(), b = app({ name: "PiTest Other" });
	await installed(a);
	renameSync(appFolder(a.id), join(root, "apps", `.${a.id}`));
	await installed(b, { exe: logging });
	assert.ok(launchers().includes(hashOf(shipped)), "the list still starts it");
	const { pid } = ask("launch", 4, join(root, "launcher", hashOf(shipped), "pi-app.exe"), "--remove", a.id);
	const box = await until("the question", () => dialogOf(pid));
	assert.match(textIn(box), /PiTest Budget/);
	pressIn(box, "Remove");
	await until("its end", () => !alive(pid), 20000);
	assert.equal(entryOf(a.id), null);
	assert.ok(existsSync(appFolder(b.id)));
});

test("a launcher file someone holds stays until the next time, and is no error", async () => {
	const a = app();
	await installed(a);
	const holder = spawn(join(obj, "probe.exe"), ["hold", join(root, "launcher", hashOf(shipped), "pi-app.exe")], { stdio: ["pipe", "pipe", "ignore"] });
	await new Promise((done) => holder.stdout.once("data", done));
	assert.equal((await uninstall(a.id)).ok, true);
	gone(a.id);
	assert.ok(launchers().includes(hashOf(shipped)));
	holder.stdin.end("\n");
	await new Promise((done) => holder.on("exit", done));
	await uninstall(newId());
	assert.ok(!launchers().includes(hashOf(shipped)));
});

test("browser data someone holds: said in words, the app stays whole and can be removed later", async () => {
	const a = app();
	await installed(a);
	mkdirSync(join(appFolder(a.id), "web"));
	writeFileSync(join(appFolder(a.id), "web", "held"), "x");
	const holder = spawn(join(obj, "probe.exe"), ["hold", join(appFolder(a.id), "web", "held")], { stdio: ["pipe", "pipe", "ignore"] });
	await new Promise((done) => holder.stdout.once("data", done));
	const answer = await uninstall(a.id, shipped, "--known");
	assert.equal(answer.ok, false);
	assert.match(answer.error, /in use and could not be removed/);
	assert.ok(existsSync(join(appFolder(a.id), "app.json")) && existsSync(join(folders.desktop, "PiTest Budget.lnk")) && existsSync(join(startMenu, "PiTest Budget.lnk")) && entryOf(a.id));
	holder.stdin.end("\n");
	await new Promise((done) => holder.on("exit", done));
	assert.equal((await uninstall(a.id)).ok, true);
	gone(a.id);
});

test("an app that is not there any more: said so, not asked", async () => {
	const { pid } = ask("launch", 4, shipped, "--remove", newId());
	const box = await until("the words", () => dialogOf(pid));
	assert.match(textIn(box), /not installed on this computer any more/);
	pressIn(box, "OK");
	await until("its end", () => !alive(pid));
});
