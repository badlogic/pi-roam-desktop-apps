import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, afterEach, test } from "node:test";
import { alive, app, appFolder, ask, boxesOf, cleanUp, closed, command, download, folders, hashOf, holding, icon, installed, launchers, leftovers, logging, newId, opened, packed, probe, processes, root, serve, sha, shipped, sleep, startMenu, uninstall, until, windowsOf, wordsOf, work, buttonOf } from "./lib.mjs";

const secret = "SECRETSTART";
afterEach(cleanUp);
after(() => assert.deepEqual(leftovers(), []));
const jsonOf = (id, name = "app.json") => JSON.parse(readFileSync(join(appFolder(id), name), "utf8"));
const start = (a) => new URL(a.url).origin + `/_pi-roam/sign-in/desktop-app/#${a.id}.${secret}`;

test("an install puts everything where the contract says", async () => {
	const a = app({ name: "PiTest Bücher" });
	a.start = start(a);
	const folder = packed(a), hash = hashOf(shipped);
	const answer = await command(shipped, "--install", folder);
	const wanted = [join(folders.desktop, "PiTest Bücher.lnk"), join(startMenu, "PiTest Bücher.lnk")];
	assert.deepEqual(answer, { code: 0, pid: answer.pid, ok: true, shortcuts: wanted });
	assert.deepEqual(jsonOf(a.id), a);
	assert.deepEqual(jsonOf(a.id, "install.json"), { v: 1, launcher: hash });
	assert.deepEqual(readFileSync(join(appFolder(a.id), "icon.ico")), icon());
	assert.deepEqual(readFileSync(join(root, "launcher", hash, "pi-app.exe")), readFileSync(shipped));
	assert.deepEqual(readdirSync(appFolder(a.id)).sort(), ["app.json", "icon.ico", "install.json"]);
	assert.ok(!existsSync(join(folder, "app.json")), "the folder's app.json is taken");
	assert.equal(windowsOf(a.id).length, 0, "no window");
	for (const path of wanted) {
		assert.deepEqual(ask("lnk", path), { hr: 0, target: join(root, "launcher", hash, "pi-app.exe"), arguments: `--app ${a.id}`, icon: join(appFolder(a.id), "icon.ico"), appId: `badlogic.PiApps.${a.id}` });
		const bytes = readFileSync(path);
		assert.ok(!bytes.includes(secret) && !bytes.includes(Buffer.from(secret, "utf16le")), "no start address in a shortcut");
	}
});

test("uninstall answers with what it removed, and a second time with nothing", async () => {
	const a = app();
	const { shortcuts } = await installed(a);
	const first = await uninstall(a.id);
	assert.deepEqual([first.code, first.ok, first.shortcuts], [0, true, shortcuts]);
	for (const path of [...shortcuts, appFolder(a.id)]) assert.ok(!existsSync(path), path);
	const second = await uninstall(a.id);
	assert.deepEqual([second.code, second.ok, second.shortcuts], [0, true, []]);
	for (const id of ["", "x", "..", "../../apps", "a/b", "UPPERCASE00"]) assert.equal((await uninstall(id)).ok, false, id);
});

test("names a file cannot have, and odd ones it can", async () => {
	const eighty = "PiTest " + "x".repeat(73), faces = "PiTest " + "😀".repeat(73), coder = "PiTest 👩‍💻👨‍👩‍👧";
	const table = { 'PiTest "q" <a>:/\\|?*': "PiTest -q- -a-------", "PiTest 漢字かな": "PiTest 漢字かな", "PiTest Öl & Ähre's 100% (2)": "PiTest Öl & Ähre's 100% (2)", [coder]: coder, "PiTest dots...": "PiTest dots...", [eighty]: eighty, [faces]: faces };
	for (const [name, file] of Object.entries(table)) {
		const a = app({ name });
		const { shortcuts } = await installed(a);
		assert.deepEqual(shortcuts, [join(folders.desktop, `${file}.lnk`), join(startMenu, `${file}.lnk`)]);
		for (const path of shortcuts) assert.equal(ask("lnk", path).arguments, `--app ${a.id}`, path);
		assert.equal(jsonOf(a.id).name, name);
		assert.deepEqual((await uninstall(a.id)).shortcuts, shortcuts);
	}
	for (const [name, file] of [["CON", "CON-"], ["nul.PiTest", "nul-.PiTest"], ["COM1", "COM1-"]]) {
		const a = app({ name });
		const { shortcuts } = await installed(a);
		assert.deepEqual(shortcuts.map((s) => basename(s)), [`${file}.lnk`, `${file}.lnk`]);
		await uninstall(a.id);
		for (const path of shortcuts) assert.ok(!existsSync(path));
	}
});

test("a taken name gets a number, a renamed shortcut stays the app's own", async () => {
	const other = join(folders.desktop, "PiTest Twice.lnk");
	writeFileSync(other, "someone else's");
	try {
		const a = app({ name: "PiTest Twice" }), b = app({ name: "PiTest Twice" });
		assert.deepEqual((await installed(a)).shortcuts, [join(folders.desktop, "PiTest Twice (2).lnk"), join(startMenu, "PiTest Twice.lnk")]);
		assert.deepEqual((await installed(b)).shortcuts, [join(folders.desktop, "PiTest Twice (3).lnk"), join(startMenu, "PiTest Twice (2).lnk")]);
		assert.deepEqual((await installed(a)).shortcuts, [join(folders.desktop, "PiTest Twice (2).lnk"), join(startMenu, "PiTest Twice.lnk")], "the same again keeps its own");
		renameSync(join(folders.desktop, "PiTest Twice (2).lnk"), join(folders.desktop, "PiTest mine.lnk"));
		assert.deepEqual((await installed({ ...a, name: "PiTest Other" })).shortcuts, [join(folders.desktop, "PiTest Other.lnk"), join(startMenu, "PiTest Other.lnk")]);
		assert.deepEqual(readdirSync(folders.desktop).filter((n) => n.startsWith("PiTest")).sort(), ["PiTest Other.lnk", "PiTest Twice (3).lnk", "PiTest Twice.lnk"]);
		renameSync(join(folders.desktop, "PiTest Other.lnk"), join(folders.desktop, "PiTest renamed.lnk"));
		assert.deepEqual((await uninstall(a.id)).shortcuts.map((s) => basename(s)), ["PiTest renamed.lnk", "PiTest Other.lnk"]);
		assert.equal(readFileSync(other, "utf8"), "someone else's");
	} finally {
		rmSync(other);
	}
});

test("a folder that breaks a rule is refused in words, and nothing is left", async () => {
	const good = app(), before = existsSync(root);
	const cases = [
		["no folder", join(work, "none")], ["a file", process.execPath], ["empty", packed(undefined, null)], ["no icon", packed(app(), null)], ["no app.json", packed(undefined)],
		["icon is text", packed(app(), Buffer.from("hello"))], ["icon cut off", packed(app(), icon().subarray(0, 500))], ["not json", packed("{")], ["latin1", packed(Buffer.from('{"v":1,"id":"pitest0000","name":"\xfc","url":"https://a.example"}', "latin1"))],
		["too large", packed(JSON.stringify({ ...app(), more: "x".repeat(70000) }))], ["version 2", packed({ ...app(), v: 2 })], ["id", packed({ ...app(), id: "../../evil00" })], ["name", packed({ ...app(), name: "" })], ["name 81", packed({ ...app(), name: "😀".repeat(81) })],
		["bidi", packed({ ...app(), name: "PiTest \u202Efdp.exe" })], ["space", packed({ ...app(), name: "PiTest " })], ["http", packed({ ...app(), url: "http://pi.example/" })], ["start elsewhere", packed({ ...app(), start: `https://evil.example/#${secret}` })],
	];
	for (const [what, folder] of cases) {
		const answer = await command(shipped, "--install", folder);
		assert.deepEqual([answer.code, answer.ok], [1, false], what);
		assert.match(answer.error, /^[A-Z].*\.$/, what);
		assert.ok(!answer.error.includes(secret) && !answer.error.includes("example"), `${what} quotes app.json: ${answer.error}`);
	}
	for (const args of [["--install"], ["--install", "a", "b"], ["--install", "a", "--open", "c"], ["--uninstall"], ["--uninstall", good.id, "x"]]) assert.deepEqual(Object.values(await command(shipped, ...args)).includes(false), true, args.join(" "));
	assert.equal(existsSync(root), before, "no folder made");
	assert.deepEqual(leftovers(), []);
});

test("the same id again replaces its own: name, icon, address, launcher", async () => {
	const a = app();
	await installed(a);
	writeFileSync(join(appFolder(a.id), "window.json"), "{}");
	mkdirSync(join(appFolder(a.id), "web"));
	const b = { ...a, name: "PiTest Renamed", url: "https://pi.example/other" };
	await installed(b, { exe: logging, ico: icon([200, 0, 0]) });
	assert.deepEqual(jsonOf(a.id), b);
	assert.deepEqual(readFileSync(join(appFolder(a.id), "icon.ico")), icon([200, 0, 0]));
	assert.ok(existsSync(join(appFolder(a.id), "web")) && existsSync(join(appFolder(a.id), "window.json")), "its data stays");
	assert.ok(launchers().includes(hashOf(logging)) && !launchers().includes(hashOf(shipped)), "the launcher no app uses is gone");
	assert.deepEqual(leftovers().map((p) => basename(p)).sort(), [a.id, "PiTest Renamed.lnk", "PiTest Renamed.lnk", `PiApps.${a.id}`].sort());
});

test("a start address that worked is not taken a second time", async () => {
	const a = app();
	a.start = start(a);
	await installed(a);
	writeFileSync(join(appFolder(a.id), "install.json"), JSON.stringify({ v: 1, launcher: hashOf(shipped), used: sha(a.start) }));
	await installed(a);
	assert.equal(jsonOf(a.id).start, undefined);
	assert.equal(jsonOf(a.id, "install.json").used, sha(a.start));
	const fresh = { ...a, start: `${a.start}2` };
	await installed(fresh);
	assert.equal(jsonOf(a.id).start, fresh.start, "a new one is");
});

test("launchers stay while an app uses them", async () => {
	const a = app(), b = app({ name: "PiTest B" });
	await installed(a);
	await installed(b, { exe: logging });
	assert.ok(launchers().includes(hashOf(shipped)) && launchers().includes(hashOf(logging)));
	await uninstall(a.id, logging);
	assert.ok(!launchers().includes(hashOf(shipped)) && launchers().includes(hashOf(logging)));
	// An app that does not say which it uses keeps them all.
	await installed(a);
	writeFileSync(join(appFolder(b.id), "install.json"), "{");
	await uninstall(a.id);
	assert.ok(launchers().includes(hashOf(shipped)) && launchers().includes(hashOf(logging)));
	await uninstall(b.id);
	assert.ok(!launchers().includes(hashOf(shipped)));
});

test("many installs at once: the same app, and different ones", async () => {
	const same = app({ name: "PiTest Same" }), others = Array.from({ length: 4 }, () => app({ name: "PiTest Crowd" }));
	const answers = await Promise.all([...Array.from({ length: 4 }, () => same), ...others].map((a) => command(shipped, "--install", packed(a))));
	for (const answer of answers) assert.equal(answer.ok, true, answer.error);
	assert.deepEqual(leftovers().filter((p) => p.startsWith(folders.desktop)).map((p) => basename(p)).sort(), ["PiTest Crowd (2).lnk", "PiTest Crowd (3).lnk", "PiTest Crowd (4).lnk", "PiTest Crowd.lnk", "PiTest Same.lnk"]);
	const gone = await Promise.all([same, same, ...others].map((a) => uninstall(a.id)));
	for (const answer of gone) assert.equal(answer.ok, true, answer.error);
	assert.deepEqual(leftovers(), []);
});

test("an install killed at any moment is finished by the next", async () => {
	for (let i = 0; i < 25; i++) {
		const a = app({ name: "PiTest Killed" });
		a.start = start(a);
		const child = spawn(shipped, ["--install", packed(a)], { stdio: "ignore" });
		await sleep(i * 6);
		child.kill("SIGKILL");
		await new Promise((done) => (child.exitCode !== null || child.signalCode ? done() : child.on("exit", done)));
		const answer = await installed(a);
		assert.equal(answer.shortcuts.length, 2);
		assert.deepEqual(readdirSync(appFolder(a.id)).sort(), ["app.json", "icon.ico", "install.json"], `killed after ${i * 6} ms`);
		assert.deepEqual(readdirSync(join(root, "apps")).filter((n) => n.startsWith(".")), []);
		const removed = await uninstall(a.id);
		assert.deepEqual([removed.ok, removed.error], [true, undefined]);
		assert.deepEqual(leftovers(), []);
	}
});

test("what an interrupted install left goes with the next", async () => {
	const a = app(), dead = newId();
	await installed(a);
	mkdirSync(join(root, "apps", `.${dead}`));
	writeFileSync(join(root, "apps", `.${dead}`, "app.json"), secret);
	writeFileSync(join(appFolder(a.id), "app.json.new"), secret);
	rmSync(join(appFolder(a.id), "app.json"));
	await installed(a);
	assert.deepEqual(readdirSync(join(root, "apps")).filter((n) => n.startsWith(".")), []);
	assert.deepEqual(holding(root, secret), []);
});

test("a folder that cannot be written to: words, and the old app as it was", async () => {
	const a = app();
	await installed(a);
	const locked = (path, rights) => execFileSync("icacls", [path, "/deny", `*S-1-1-0:${rights}`]), free = (path) => execFileSync("icacls", [path, "/remove:d", "*S-1-1-0"]);
	const apps = join(root, "apps");
	locked(apps, "(AD,WD)");
	try {
		const answer = await command(shipped, "--install", packed(app({ name: "PiTest Refused" })));
		assert.deepEqual([answer.code, answer.ok], [1, false]);
		assert.match(answer.error, /Pi Apps.*could not be made \(Windows error 5/);
	} finally {
		free(apps);
	}
	assert.ok(!leftovers().some((p) => p.includes("Refused")));
	locked(appFolder(a.id), "(AD,WD)");
	try {
		const answer = await command(shipped, "--install", packed({ ...a, name: "PiTest Changed" }, icon([1, 2, 3])));
		assert.deepEqual([answer.code, answer.ok], [1, false]);
		assert.match(answer.error, /could not be written \(Windows error 5/);
	} finally {
		free(appFolder(a.id));
	}
	assert.deepEqual(jsonOf(a.id), a);
	assert.deepEqual(readFileSync(join(appFolder(a.id), "icon.ico")), icon());
	assert.ok(existsSync(join(folders.desktop, "PiTest Budget.lnk")) && !existsSync(join(folders.desktop, "PiTest Changed.lnk")));
	locked(root, "(AD,WD)");
	try {
		assert.match((await command(shipped, "--install", packed(app()))).error, /cannot be written to/);
	} finally {
		free(root);
	}
});

test("apps moved to another place by a link stay there, link and all", async () => {
	const elsewhere = join(work, "moved"), a = app(), b = app({ name: "PiTest Other" });
	if (existsSync(root)) return console.log("skipped: this person has apps");
	mkdirSync(elsewhere);
	symlinkSync(elsewhere, root, "junction");
	try {
		await installed(a);
		await command(shipped, "--install", packed({ ...b, url: "x" }));
		await installed(b);
		await uninstall(b.id);
		assert.ok(lstatSync(root).isSymbolicLink() && existsSync(join(elsewhere, "apps", a.id, "app.json")));
		await uninstall(a.id);
		assert.ok(lstatSync(root).isSymbolicLink());
	} finally {
		rmdirSync(root);
	}
});

test("a file someone holds is waited for", async () => {
	const a = app();
	await installed(a);
	const holder = spawn(join(import.meta.dirname, "..", "obj", "probe.exe"), ["hold", join(appFolder(a.id), "icon.ico")], { stdio: ["pipe", "pipe", "ignore"] });
	await new Promise((done) => holder.stdout.once("data", done));
	setTimeout(() => holder.stdin.end("\n"), 1000);
	await installed(a, { ico: icon([9, 9, 9]) });
	assert.deepEqual(readFileSync(join(appFolder(a.id), "icon.ico")), icon([9, 9, 9]));
	// Windows' search holds a new shortcut for a moment.
	for (const act of [() => installed({ ...a, name: "PiTest Held" }), () => uninstall(a.id)]) {
		const path = leftovers().find((p) => p.startsWith(startMenu));
		const reader = spawn(join(import.meta.dirname, "..", "obj", "probe.exe"), ["hold", path], { stdio: ["pipe", "pipe", "ignore"] });
		await new Promise((done) => reader.stdout.once("data", done));
		setTimeout(() => reader.stdin.end("\n"), 1000);
		const answer = await act();
		assert.deepEqual([answer.ok, answer.error], [true, undefined]);
		assert.ok(!existsSync(path));
	}
});

test("--open opens the app and does not keep the caller waiting", async () => {
	const server = await serve({ "*": "<title>x</title>hello" });
	const a = app({ url: `${server.base}/at/x` }), begun = Date.now();
	await installed(a, { open: true });
	assert.ok(Date.now() - begun < 8000, "the pipe was let go");
	const window = await until("the window", () => windowsOf(a.id)[0]);
	await until("the page", () => server.hits("/at/x"));
	assert.equal(window.title, a.name);
	await closed(a.id);
	await server.stop();
});

test("installing over an app that runs: reopened when something changed, left alone when not", async () => {
	const server = await serve({ "*": "hello" });
	const a = app({ url: `${server.base}/at/x` });
	await installed(a);
	const { pid } = await opened(a.id);
	await until("the page", () => server.hits("/at/x"));
	await installed(a);
	assert.equal(windowsOf(a.id)[0].pid, pid, "nothing changed: the same window");
	const b = { ...a, name: "PiTest New name", url: `${server.base}/at/new` };
	await installed(b);
	const window = await until("the new window", () => windowsOf(a.id).find((w) => w.pid !== pid));
	assert.equal(window.title, b.name);
	await until("the new page", () => server.hits("/at/new"));
	assert.ok(!alive(pid));
	await closed(a.id);
	await installed(a);
	await sleep(500);
	assert.equal(windowsOf(a.id).length, 0, "one that was closed stays closed");
	await server.stop();
});

test("uninstall while it runs, also when it hangs", async () => {
	const server = await serve({ "*": "<script>localStorage.a=1;document.cookie='a=1;max-age=9999'</script>hello" });
	for (const hang of [false, true]) {
		const a = app({ url: `${server.base}/at/x` });
		await installed(a);
		const { pid } = await opened(a.id), before = server.hits("/at/x");
		await until("the page", () => server.hits("/at/x") > before - 1 && existsSync(join(appFolder(a.id), "web")));
		await sleep(500);
		if (hang) probe("suspend", pid);
		const answer = await uninstall(a.id);
		assert.deepEqual([answer.ok, answer.error], [true, undefined]);
		assert.ok(!alive(pid) && !existsSync(appFolder(a.id)));
		assert.deepEqual(leftovers(), []);
		assert.deepEqual(processes().filter((p) => p.command.includes(a.id)), []);
	}
	await server.stop();
});

test("uninstall from a copy elsewhere while the installed launcher runs another app", async () => {
	const server = await serve({ "*": "hello" });
	const a = app({ name: "PiTest A", url: `${server.base}/a` }), b = app({ name: "PiTest B", url: `${server.base}/b` }), copy = join(work, "copy.exe");
	copyFileSync(shipped, copy);
	await installed(a);
	await installed(b);
	const { pid } = await opened(b.id);
	assert.equal((await uninstall(a.id, copy)).ok, true);
	assert.ok(alive(pid) && existsSync(join(root, "launcher", hashOf(shipped), "pi-app.exe")));
	assert.equal((await uninstall(b.id, copy)).ok, true);
	assert.ok(!alive(pid) && !launchers().includes(hashOf(shipped)));
	await server.stop();
});

const run = (file) => ask("launch", 4, file).pid;
async function said(pid) {
	const box = await until("a message box", () => boxesOf(pid)[0]);
	const words = wordsOf(box);
	probe("press", buttonOf(box, "OK").hwnd);
	await until("its end", () => !alive(pid));
	return words;
}

test("a download installs what it carries, opens it, and can be opened again", async () => {
	let used = false;
	const server = await serve({ "/at/x": "the app", "/sign-in": (_, res) => { used = true; res.writeHead(200, { "content-type": "text/html" }).end("<script>location.replace('/at/x')</script>"); } });
	const a = app({ name: "PiTest Übung", url: `${server.base}/at/x` });
	a.start = `${server.base}/sign-in#${secret}`;
	const file = join(work, "PiTest Übung (1).exe"), bytes = download(shipped, a);
	writeFileSync(file, bytes);
	const pid = run(file);
	const window = await until("the window", () => windowsOf(a.id)[0]);
	await until("the page", () => used && server.hits("/at/x"));
	await until("the download's own process ends", () => !alive(pid));
	assert.deepEqual(readFileSync(join(root, "launcher", hashOf(shipped), "pi-app.exe")), readFileSync(shipped), "the installed launcher carries no trailer");
	assert.deepEqual(readFileSync(file), bytes, "the download stays as it is");
	assert.ok(existsSync(join(folders.desktop, "PiTest Übung.lnk")));
	await until("the start is dropped", () => jsonOf(a.id).start === undefined);
	run(file);
	await sleep(1500);
	assert.deepEqual(windowsOf(a.id).map((w) => w.pid), [window.pid], "opened again: the same window");
	await closed(a.id);
	run(file);
	await until("the window again", () => windowsOf(a.id)[0]);
	await until("the page again", () => server.hits("/at/x") === 2);
	assert.equal(server.hits("/sign-in"), 1, "the used start is not opened again");
	await closed(a.id);
	await server.stop();
});

test("a damaged download says so and installs nothing", async () => {
	const good = download(shipped, app()), end = good.length;
	const at = (offset, value) => { const b = Buffer.from(good); b.writeUInt32LE(value, end - offset); return b; };
	const cases = { "json length": at(16, 0xffffffff), "icon length": at(12, 0x7fffffff), "zero": at(16, 0), "swapped": download(shipped, "{}"), "a trailer twice": Buffer.concat([good, good.subarray(readFileSync(shipped).length)]) };
	for (const [what, bytes] of Object.entries(cases)) {
		const file = join(work, `damaged ${what}.exe`);
		writeFileSync(file, bytes);
		assert.match(await said(run(file)), /damaged|names no version/, what);
	}
	const evil = join(work, "evil.exe");
	writeFileSync(evil, download(shipped, { ...app(), start: `https://evil.example/${secret}` }));
	const words = await said(run(evil));
	assert.ok(!words.includes(secret) && !words.includes("evil"), words);
	assert.deepEqual(leftovers(), []);
});

test("without an app in it, it says what it is", async () => {
	assert.match(await said(run(shipped)), /It has no app in it/);
	const cut = join(work, "cut.exe");
	writeFileSync(cut, download(shipped, app()).subarray(0, -100));
	assert.match(await said(run(cut)), /download is not complete/);
	assert.match(await said(ask("launch", 4, shipped, "--app", "../../evil0").pid), /no app's id/);
	assert.match(await said(ask("launch", 4, shipped, "--app", newId()).pid), /not installed on this computer/);
	assert.match(await said(ask("launch", 4, shipped, "C:\\some file.txt").pid), /does not know/);
});

test("no DLL lying beside the download is loaded", async () => {
	const folder = join(work, "downloads"), pid = run(shipped);
	await until("the box", () => boxesOf(pid)[0]);
	const names = execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${pid}).Modules.ModuleName`], { encoding: "utf8" }).split("\r\n").filter((n) => /\.dll$/i.test(n));
	await said(pid);
	assert.ok(names.length > 20);
	mkdirSync(folder);
	// Not libraries: a start that takes one fails. These were taken once, through urlmon.dll.
	for (const name of [...names, "iertutil.dll", "netutils.dll", "srvcli.dll"]) writeFileSync(join(folder, name), "no library");
	copyFileSync(shipped, join(folder, "pi-app.exe"));
	assert.match(await said(run(join(folder, "pi-app.exe"))), /It has no app in it/);
	writeFileSync(join(folder, "pi-app.exe"), download(shipped, { ...app(), id: "x" }));
	assert.match(await said(run(join(folder, "pi-app.exe"))), /id must be/);
});
