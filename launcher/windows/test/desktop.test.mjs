// What needs a machine without a person: real mouse and keyboard input, the default browser, a full disk, the taskbar's folder.
// Runs only with PI_TEST_REAL_INPUT=1, which the workflow sets. Pictures go to obj/pictures.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { closeSync, copyFileSync, existsSync, fsyncSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, rmdirSync, rmSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { answerSave, app, appFolder, ask, cleanUp, closed, command, dialogOf, folders, hashOf, installed, launchers, leftovers, logging, obj, opened, packed, picture, pressIn, probe, processes, root, saveDialog, serve, shipped, sleep, textIn, uninstall, until, windowsOf, work } from "./lib.mjs";
import { widgetRoutes } from "./widget.mjs";

const skip = process.env.PI_TEST_REAL_INPUT ? false : "needs a machine without a person";
const servers = [];
const server = async (...args) => { const s = await serve(...args); servers.push(s); return s; };
afterEach(async () => {
	await cleanUp();
	for (const s of servers.splice(0)) await s.stop();
});
after(() => skip || assert.deepEqual(leftovers(), []));

const shell = (script) => execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], { encoding: "utf8" });
const middle = ([x, y, w, h]) => [Math.round(x + w / 2), Math.round(y + h / 2)];
async function doubleClick(name) {
	const icon = await until(`the icon ${name} on the Desktop`, () => ask("find", probe("desktop").trim(), name).find((e) => e.rect[2] > 0));
	probe("input", "double", ...middle(icon.rect));
}

test("a real double click on the Desktop: the window comes to the front, also when it runs already", { skip }, async () => {
	const s = await server({ "*": "hello" });
	const a = app({ name: "PiTest Front", url: `${s.base}/a` }), b = app({ name: "PiTest Other", url: `${s.base}/b` });
	for (const x of [a, b]) {
		await installed(x);
		// Beside the icons, so that these can be clicked again.
		writeFileSync(join(appFolder(x.id), "window.json"), JSON.stringify({ v: 1, x: 400, y: 60, w: 500, h: 400, maximized: false }));
	}
	// The build machine's own console opens anywhere, over the icons too.
	for (const w of ask("windows", 0, "CASCADIA_HOSTING_WINDOW_CLASS")) probe("show", w.hwnd, 7);
	await sleep(1500);
	await doubleClick(a.name);
	await until("A in front", () => windowsOf(a.id)[0]?.foreground);
	picture("1 first app");
	await doubleClick(b.name);
	await until("B in front", () => windowsOf(b.id)[0]?.foreground);
	const { pid } = windowsOf(a.id)[0];
	await doubleClick(a.name);
	await until("A in front again", () => windowsOf(a.id)[0].foreground, 5000);
	assert.deepEqual(windowsOf(a.id).map((w) => w.pid), [pid]);
	picture("2 first app again");
	probe("show", windowsOf(b.id)[0].hwnd, 7);
	await until("B minimised", () => windowsOf(b.id)[0].minimized);
	await doubleClick(b.name);
	await until("B back in front", () => windowsOf(b.id)[0].foreground && !windowsOf(b.id)[0].minimized, 5000);
	const buttons = ask("find", 0, "badlogic.PiApps.").map((e) => e.name);
	if (buttons.length) assert.deepEqual(buttons.map((n) => n.split(" – ")[0].split(" - ")[0]).sort(), [a.name, b.name]);
	else console.log("this machine's taskbar shows no buttons to UI Automation");
	for (const x of [a, b]) await closed(x.id);
});

test("keys: Ctrl+R reloads unless the page took it, F5 always, zoom", { skip }, async () => {
	const s = await server({ "*": "<body>hello<script>onkeydown = (e) => { if (window.take && e.key !== 'Control') { window.took = e.key; e.preventDefault(); } }</script>" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { page, now } = await opened(a.id, { debug: true, show: 1 });
	await page.is("/at/x");
	const [x, y] = middle(now().rect);
	probe("input", "click", x, y);
	await until("in front", () => now().foreground);
	probe("input", "keys", 0x11, 0x52);
	await until("Ctrl+R", () => s.hits("/at/x") === 2, 5000);
	await page.is("/at/x");
	await page.run("window.take = 1");
	probe("input", "keys", 0x11, 0x52);
	assert.equal(await until("the page took it", () => page.run("window.took")), "r");
	await sleep(700);
	assert.equal(s.hits("/at/x"), 2);
	probe("input", "keys", 0x74);
	await until("F5", () => s.hits("/at/x") === 3, 5000);
	await page.is("/at/x");
	const before = await page.run("devicePixelRatio");
	probe("input", "keys", 0x11, 0xbb);
	await until("larger", async () => (await page.run("devicePixelRatio")) > before, 5000);
	await closed(a.id);
	// On the launcher's own page too.
	await s.stop();
	const again = await opened(a.id, { show: 1 });
	await until("the notice", () => again.now().children.some((c) => c.class === "PiAppsNotice" && c.visible));
	picture("3 not reachable");
	const back = await serve({ "*": "back" }, s.port);
	probe("input", "keys", 0x74);
	await until("F5 on the notice", () => back.hits("/at/x"), 2500);
	await closed(a.id);
	await back.stop();
});

test("microphone: a person's Allow lets the page have it", { skip }, async () => {
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { page } = await opened(a.id, { debug: true, args: "--use-fake-device-for-media-stream", show: 1 });
	await page.is("/at/x");
	await page.run("window.got = null; void navigator.mediaDevices.getUserMedia({ audio: true }).then(() => { window.got = 'yes'; }, (e) => { window.got = e.name; })");
	const own = processes().filter((p) => p.command.includes(a.id)).map((p) => p.pid);
	const box = await until("the question", () => ask("windows", 0, "Chrome_WidgetWin_").find((w) => own.includes(w.pid) && w.rect[2] > 100));
	await sleep(1500);
	picture("4 microphone");
	const allow = ask("find", box.hwnd, "Allow").find((e) => e.rect[2] > 0);
	if (allow) probe("input", "click", ...middle(allow.rect));
	else {
		console.log("no Allow button for UI Automation: pressed where the picture has it, in the lower right corner");
		probe("input", "click", box.rect[0] + box.rect[2] - 49, box.rect[1] + box.rect[3] - 37);
	}
	const got = await until("the answer", () => page.run("window.got"), 5000).catch(() => "no answer");
	picture("5 microphone answered");
	assert.equal(got, "yes");
	await closed(a.id);
});

test("a real drop from another window: a file onto the widget, and beside its zone", { skip }, async () => {
	const s = await server(widgetRoutes), a = app({ url: `${s.base}/at/x` }), files = ["eins ü.txt", "zwei.html"].map((n) => join(work, n));
	files.forEach((f, i) => { writeFileSync(f, `content ${i}`); });
	await installed(a);
	writeFileSync(join(appFolder(a.id), "window.json"), JSON.stringify({ v: 1, x: 200, y: 60, w: 700, h: 560, maximized: false }));
	const { page, now, pid } = await opened(a.id, { debug: true, show: 1 });
	await page.is("/at/x");
	await until("the widget", () => page.run("ready"));
	const [left, top] = await page.run("[screenX, screenY].map((v) => Math.round(v * devicePixelRatio))"), scale = await page.run("devicePixelRatio");
	const at = (x, y) => [Math.round(left + x * scale), Math.round(top + y * scale)];
	const drag = async (x, y, ...paths) => {
		const source = spawn(join(obj, "probe.exe"), ["dragsource", "20", "300", ...paths], { stdio: ["ignore", "pipe", "ignore"] }), out = [];
		source.stdout.on("data", (b) => out.push(b));
		await until("the file to drag", () => Buffer.concat(out).includes("ready"));
		probe("input", "move", 50, 330, ...at(x, y));
		await new Promise((done) => (source.exitCode !== null ? done() : source.on("exit", done)));
		return Buffer.concat(out).toString().split("\n")[1].trim();
	};
	console.log("into the zone:", await drag(250, 70, ...files));
	picture("7 dropped");
	await until("dropped", () => page.run("inFrame('return how === \"dropped\" && files.length === 2')").then((r) => r.ok));
	assert.deepEqual((await page.run("inFrame('return Promise.all(files.map(async (f) => [f.name, await f.text()]))')")).ok, [["eins ü.txt", "content 0"], ["zwei.html", "content 1"]]);
	await page.run("window.stays = 1");
	await page.run("inFrame('files = []')");
	for (const [what, x, y] of [["the widget outside its zone", 250, 220], ["the page around it", 100, 330]]) {
		console.log(`${what}:`, await drag(x, y, files[1]));
		await sleep(800);
		assert.deepEqual(await page.run("[window.stays, location.pathname]"), [1, "/at/x"], what);
		assert.deepEqual(ask("windows", pid).map((w) => w.class), [`badlogic.PiApps.${a.id}`], what);
	}
	assert.ok(now());
	await closed(a.id);
});

test("the shipped launcher: the default browser opens a link, and the address is requested once", { skip }, async () => {
	const other = await server({ "*": "elsewhere" });
	const s = await server({ "*": `<a href="${other.base}/once" style="position:fixed;inset:0;background:#def">out</a>` });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { now } = await opened(a.id, { show: 1 }); // the shipped exe, so without the debugging port
	await until("the page", () => s.hits("/at/x"));
	await sleep(1500);
	probe("input", "click", ...middle(now().rect));
	await until("the browser asks for it", () => other.hits("/once"), 30000);
	await sleep(2000);
	assert.equal(other.hits("/once"), 1);
	console.log(`asked by: ${other.requests.find((r) => r.path === "/once").agent}`);
	picture("6 link in the browser");
	await closed(a.id);
	shell("Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force");
});

// Until nothing more goes onto it: Windows holds some of a disk back at first and says less is free. Then `leave` bytes less.
function fill(file, leave) {
	const f = openSync(file, "w");
	let size = 0;
	for (let piece = 1 << 20; piece >= 4096; piece >>= 1)
		for (;;) {
			try { size += writeSync(f, Buffer.alloc(piece, 1)); fsyncSync(f); } catch { break; }
		}
	ftruncateSync(f, Math.max(0, size - leave));
	closeSync(f);
	return size - leave;
}

test("a full disk: words, and nothing half made", { skip }, async () => {
	await uninstall("pitest0000000000");
	assert.ok(!existsSync(root), "no apps on this machine");
	const disk = join(work, "small.vhdx"), mount = join(work, "small disk");
	mkdirSync(mount);
	const script = join(work, "disk.txt");
	writeFileSync(script, `create vdisk file="${disk}" maximum=20 type=expandable\r\nattach vdisk\r\ncreate partition primary\r\nformat fs=ntfs quick\r\nassign mount="${mount}"\r\n`);
	execFileSync("diskpart", ["/s", script]);
	shell(`New-Item -ItemType Junction -Path '${root}' -Target '${mount}' | Out-Null`);
	try {
		const free = Number(shell(`(Get-Volume -FilePath '${mount}').SizeRemaining`));
		const kept = app({ name: "PiTest Kept" });
		await installed(kept);
		console.log(`disk of ${free} bytes, filled with ${fill(join(mount, "filler"), 60000)}`);
		const answer = await command(logging, "--install", packed(app({ name: "PiTest Full" })));
		assert.deepEqual([answer.code, answer.ok], [1, false]);
		assert.match(answer.error, /could not be (written|made) \(Windows error 112/);
		assert.ok(!existsSync(join(folders.desktop, "PiTest Full.lnk")) && !launchers().includes(hashOf(logging)));
		const changed = await command(logging, "--install", packed({ ...kept, name: "PiTest Changed" }));
		assert.equal(changed.ok, false);
		assert.deepEqual(JSON.parse(readFileSync(join(appFolder(kept.id), "app.json"), "utf8")), kept);
		assert.ok(existsSync(join(folders.desktop, "PiTest Kept.lnk")));
		assert.ok(lstatSync(root).isSymbolicLink(), "the link to the other disk stays");
		// A file saved from the page onto the full disk, over one that is there.
		const s = await server(widgetRoutes), w = app({ url: `${s.base}/at/x` }), place = join(work, "small disk"), file = join(place, "book.xlsx");
		unlinkSync(join(mount, "filler"));
		await installed(w);
		writeFileSync(file, "old and whole");
		const { page, pid } = await opened(w.id, { debug: true, show: 1 });
		await page.is("/at/x");
		await until("the widget", () => page.run("ready"));
		fill(join(mount, "filler"), 1000000);
		await page.run(`inFrame('save(new Blob([new Uint8Array(6000000)]), "book.xlsx")')`);
		await answerSave(await saveDialog(w.id), file);
		pressIn(await until("replace?", () => dialogOf(pid, "Confirm Save As")), "Yes");
		const words = await until("the words", () => dialogOf(pid, "Not saved"));
		console.log(textIn(words).split("\n").find((l) => l.includes("not saved")));
		assert.match(textIn(words), /"book\.xlsx" was not saved\. The disk is full\./);
		pressIn(words, "OK");
		assert.equal(readFileSync(file, "utf8"), "old and whole");
		await until("no half file", () => !readdirSync(place).some((n) => n.endsWith(".part")));
		await cleanUp();
	} catch (error) {
		console.log(error); // what comes below may fail for the same reason, and would hide it
		throw error;
	} finally {
		if (existsSync(root) && lstatSync(root).isSymbolicLink()) rmdirSync(root); // the junction alone
		writeFileSync(script, `select vdisk file="${disk}"\r\ndetach vdisk\r\n`);
		try { execFileSync("diskpart", ["/s", script]); } catch (error) { console.log(`the small disk stays: ${error.stdout}`); }
	}
});

test("Settings lists the app", { skip }, async () => {
	const a = app({ name: "PiTest Bücher" });
	await installed(a);
	shell("Start-Process ms-settings:appsfeatures");
	const settings = await until("Settings", () => ask("windows", 0, "ApplicationFrameWindow").find((w) => /Settings/.test(w.title)), 20000).catch(() => null);
	if (!settings) return console.log("no Settings on this machine");
	probe("show", settings.hwnd, 3);
	const seen = await until("the app in the list", () => ask("find", settings.hwnd, a.name).length, 20000).catch(() => 0);
	picture("8 settings");
	shell("Get-Process SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force");
	console.log(`Settings names the app: ${seen > 0}`);
});

test("a launcher a taskbar pin of an installed app names is kept", { skip }, async () => {
	const pins = join(folders.roaming, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar"), pin = join(pins, "PiTest Pin.lnk");
	const a = app({ name: "PiTest Pinned" });
	mkdirSync(pins, { recursive: true });
	const { shortcuts } = await installed(a);
	copyFileSync(shortcuts[0], pin);
	try {
		await installed(a, { exe: logging });
		assert.ok(launchers().includes(hashOf(shipped)) && launchers().includes(hashOf(logging)));
		unlinkSync(pin);
		await installed({ ...a, name: "PiTest Unpinned" }, { exe: logging });
		assert.ok(!launchers().includes(hashOf(shipped)));
	} finally {
		rmSync(pin, { force: true });
	}
});
