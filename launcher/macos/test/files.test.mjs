// Files between the page and the computer (docs/design.md, "Files on the person's computer"): saving through the system's
// panel, file inputs, drops from the Finder, from a page and from a widget's frame, sandboxed as in Pi Roam.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync, openSync, writeSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { key, never, pids, screenshot, sh, temp, tool, ui, until } from "./lib.mjs";
import { click, close, noSheet, open, other, panel, pi, pick, place, press, pressIn, put, save, sheet, start, test } from "./screen.mjs";

const Downloads = join(homedir(), "Downloads");
const has = (file, content) => until(file, () => existsSync(file) && readFileSync(file).equals(Buffer.from(content)));
/** A click in the widget's frame. */
const clickIn = async (app, selector) => {
	ui(app.id, "set frontmost to true");
	const at = await place(app.id, selector, true);
	tool("click", at.x, at.y);
};
/** A file the browser could show, but for its header. */
const attachment = (path, name, text) => (pi.pages[path] = (send) => send(200, "text/plain", text, { "content-disposition": `attachment; filename="${name}"` }));

// ---- saving

test("each download asks where it goes: Downloads at first, then the folder used last", async () => {
	const app = await start();
	const name = `pi-app-test-${app.id}`;
	const folder = join(temp(), "Übung ordner");
	mkdirSync(folder);
	attachment("/file", `${name}.txt`, "one");
	pi.pages["/zip"] = (send) => send(200, "application/zip", "zip");
	pi.pages["/missing"] = (send) => send(404, "text/plain", "not here");
	await put(`<a id=a href="/file">Attachment</a><a id=b href="/plain" download="${name}-ünïcode 👋.html">With download</a>
		<a id=c href="/zip" download="${name}.tar.gz">Zip</a><button id=d onclick="const a = document.createElement('a'); a.href = window.URL.createObjectURL(new Blob(['from a blob'])); a.download = '${name}.blob.csv'; a.click()">Blob</button>
		<a id=e href="data:text/plain,data" download="${name}-data.txt">Data</a><a id=f href="/missing" download="${name}-missing.txt">Missing</a>`);
	await click(app.id, "#a");
	const suggested = await save(app.id, { shot: "save-panel" });
	assert.ok(`${name}.txt`.startsWith(suggested.replace(/\.txt$/, "")), suggested);
	await has(join(Downloads, `${name}.txt`), "one");
	console.log("a saved file's attributes:", sh("xattr", "-l", join(Downloads, `${name}.txt`)).out.trim());
	assert.match(sh("xattr", join(Downloads, `${name}.txt`)).out, /com\.apple\.quarantine/, "marked as downloaded");
	rmSync(join(Downloads, `${name}.txt`));
	// Elsewhere, and there from then on, also after a restart.
	await click(app.id, "#b");
	await save(app.id, { to: folder });
	await until("a name beyond ASCII", () => readdirSync(folder).some((file) => file.normalize() === `${name}-ünïcode 👋.html`));
	await click(app.id, "#c");
	await save(app.id);
	await has(join(folder, `${name}.tar.gz`), "zip");
	await click(app.id, "#d");
	await save(app.id);
	await has(join(folder, `${name}.blob.csv`), "from a blob");
	await click(app.id, "#e");
	await save(app.id);
	await has(join(folder, `${name}-data.txt`), "data");
	// Cancel cancels, and says nothing.
	await click(app.id, "#a");
	await panel(app.id, "Save");
	await pressIn(app.id, "Cancel");
	await noSheet(app.id);
	await never("a word about it", () => ui(app.id, "count sheets of window 1") !== "0");
	assert.ok(!existsSync(join(folder, `${name}.txt`)));
	// An error's page is no file.
	await click(app.id, "#f");
	assert.match(await until("what failed", () => sheet(app.id)), /-missing\.txt.*could not be saved.*404/);
	screenshot("save-failed");
	press(app.id, "OK");
	await noSheet(app.id);
	assert.equal(readdirSync(folder).length, 4, readdirSync(folder).join(", "));
	assert.equal(await pi.page("return location.pathname"), "/view/somewhere-else", "the page stayed");
	assert.deepEqual(pids(app.id).length, 1);
	// The folder went: Downloads again.
	rmSync(folder, { recursive: true });
	await click(app.id, "#a");
	await save(app.id);
	await has(join(Downloads, `${name}.txt`), "one");
	rmSync(join(Downloads, `${name}.txt`));
	await close(app);
});

test("a save that fails or is cut off leaves the file of before whole", async () => {
	const app = await start();
	const folder = temp();
	const file = (name) => join(folder, name);
	const cut = (response, name, end) => {
		response.writeHead(200, { "content-type": "application/octet-stream", "content-length": "1000000", "content-disposition": `attachment; filename="${name}"` });
		response.write("x".repeat(5000));
		if (end) setTimeout(() => response.destroy(), 6000);
	};
	pi.pages["/cut"] = (send, response) => cut(response, "cut.bin", true);
	pi.pages["/slow"] = (send, response) => cut(response, "slow.bin", false);
	attachment("/locked", "locked.txt", "new");
	attachment("/good", "good.txt", "new");
	for (const name of ["cut.bin", "slow.bin", "locked.txt", "good.txt"]) writeFileSync(file(name), "before");
	sh("chflags", "uchg", file("locked.txt"));
	await put(`<a id=a href="/cut">Cut</a><a id=b href="/slow">Slow</a><a id=c href="/locked">Locked</a><a id=d href="/good">Good</a>`);
	await click(app.id, "#d");
	await save(app.id, { to: folder, replace: true });
	await has(file("good.txt"), "new");
	await click(app.id, "#a");
	await save(app.id, { replace: true });
	assert.match(await until("what failed", () => sheet(app.id)), /cut\.bin.*could not be saved/);
	press(app.id, "OK");
	await noSheet(app.id);
	assert.equal(readFileSync(file("cut.bin"), "utf8"), "before");
	await click(app.id, "#c");
	await save(app.id, { replace: true });
	assert.match(await until("what failed", () => sheet(app.id)), /locked\.txt.*could not be saved/);
	console.log("a locked file:", sheet(app.id));
	press(app.id, "OK");
	await noSheet(app.id);
	assert.equal(readFileSync(file("locked.txt"), "utf8"), "before");
	sh("chflags", "nouchg", file("locked.txt"));
	assert.deepEqual(readdirSync(folder).sort(), ["cut.bin", "good.txt", "locked.txt", "slow.bin"], "nothing half beside them");
	// Quitting asks while one is written; staying keeps it.
	await click(app.id, "#b");
	await save(app.id, { replace: true });
	await until("the panel gone", () => ui(app.id, "count sheets of window 1") === "0");
	await until("the question", () => {
		if (/still running/.test(ui(app.id, "get value of static texts of windows as string"))) return true;
		key(app.id, "w", "command");
		return false;
	});
	screenshot("quit-while-saving");
	key(app.id, 53);
	await never("it quit", () => pids(app.id).length === 0);
	process.kill(pids(app.id)[0], "SIGKILL");
	await until("ended", () => pids(app.id).length === 0);
	assert.equal(readFileSync(file("slow.bin"), "utf8"), "before");
	assert.equal(readdirSync(folder).length, 4);
	await close(app);
});

test("a full disk: said, and the file of before stays", async () => {
	const image = join(temp(), "small");
	assert.equal(sh("hdiutil", "create", "-size", "12m", "-fs", "APFS", "-volname", "PiFull", image).code, 0);
	assert.equal(sh("hdiutil", "attach", `${image}.dmg`, "-nobrowse").code, 0);
	try {
		const app = await start();
		writeFileSync("/Volumes/PiFull/big.bin", "before");
		await put(`<button id=a onclick="const a = document.createElement('a'); a.href = window.URL.createObjectURL(new Blob([new Uint8Array(40000000)])); a.download = 'big.bin'; a.click()">Big</button>`);
		await click(app.id, "#a");
		await save(app.id, { to: "/Volumes/PiFull", replace: true });
		const said = await until("what failed", () => sheet(app.id), 30000);
		console.log("a full disk:", said);
		assert.match(said, /big\.bin.*could not be saved.*not enough room on the disk/);
		press(app.id, "OK");
		assert.equal(readFileSync("/Volumes/PiFull/big.bin", "utf8"), "before");
		assert.deepEqual(readdirSync("/Volumes/PiFull").filter((file) => !file.startsWith(".")), ["big.bin"]);
		await close(app);
	} finally {
		sh("hdiutil", "detach", "/Volumes/PiFull", "-force");
	}
});

test("a sandboxed frame without allow-downloads saves nothing, with a click or without", async () => {
	const app = await start();
	const name = `pi-app-test-${app.id}`;
	const saved = () => readdirSync(join(homedir(), "Downloads")).filter((file) => file.startsWith(name));
	const attach = (send, file) => send(200, "text/plain", "x", { "content-disposition": `attachment; filename="${name}-${file}.txt"` });
	const ways = {
		blob: `const a = document.createElement("a"); a.href = window.URL.createObjectURL(new Blob(["x"])); a.download = "${name}-blob.txt"; a.click()`,
		data: `const a = document.createElement("a"); a.href = "data:text/plain,x"; a.download = "${name}-data.txt"; a.click()`,
		link: `const a = document.createElement("a"); a.href = "${pi.origin}/attached-link"; a.click()`,
		download: `const a = document.createElement("a"); a.href = "${pi.origin}/attached-download"; a.download = "x"; a.click()`,
		location: `location.href = "${pi.origin}/attached-location"`,
		frame: `const f = document.createElement("iframe"); f.src = "${pi.origin}/attached-frame"; document.body.append(f)`,
		top: `top.location.href = "${pi.origin}/attached-top"`,
		open: `window.open("${pi.origin}/attached-open")`,
	};
	for (const way of Object.keys(ways)) pi.pages[`/attached-${way}`] = (send) => attach(send, way);
	const got = {};
	// First with allow-downloads: else a frame whose script did not run at all would pass.
	for (const [sandbox, clicked] of [["allow-scripts allow-downloads", false], ["allow-scripts", false], ["allow-scripts", true]]) {
		for (const [way, code] of Object.entries(ways)) {
			// A window opened by a click is the browser's, with its own downloads.
			if (clicked && way === "open") continue;
			await put(`<iframe id=w sandbox="${sandbox}" width=400 height=200 srcdoc="${`<button style='width:300px;height:120px' onclick='go()'>go</button><script>function go() { ${code} } onmessage = go</script>`.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>`);
			await until("the frame", () => pi.page(`return document.querySelector("#w").contentWindow !== null`));
			await new Promise((resolve) => setTimeout(resolve, 400));
			if (clicked) await click(app.id, "#w");
			else await pi.page(`document.querySelector("#w").contentWindow.postMessage("go", "*")`);
			// Each asks where to save; those of a frame that may not never get as far.
			await until("a panel or nothing", () => ui(app.id, "count sheets of window 1") !== "0", clicked || !sandbox.includes("downloads") ? 1200 : 8000).then(() => save(app.id), () => {});
			await never("nothing", () => false, 500);
			for (const file of saved()) {
				got[`${sandbox.includes("downloads") ? "allowed " : ""}${way}${clicked ? ", clicked" : ""}`] = file;
				rmSync(join(homedir(), "Downloads", file));
			}
		}
	}
	console.log("what a sandboxed frame saved:", got);
	assert.deepEqual(Object.keys(got).filter((way) => !way.startsWith("allowed ")), []);
	for (const way of ["blob", "data", "link", "download", "location", "frame"]) assert.ok(got[`allowed ${way}`], `with allow-downloads ${way} saves`);
	assert.equal(await pi.page("return location.pathname"), "/view/somewhere-else");
	assert.equal(ui(app.id, "count sheets of window 1"), "0", "and nothing is said about it");
	await close(app);
});

test("the context menu's Download Linked File works", async () => {
	const app = await start();
	const name = `pi-app-test-${app.id}.txt`;
	pi.pages["/linked"] = (send) => send(200, "text/plain", "linked", { "content-disposition": `attachment; filename="${name}"` });
	await put(`<a id=a href="/linked">Linked file</a>`);
	await click(app.id, "#a", "rightclick");
	await new Promise((resolve) => setTimeout(resolve, 1000));
	screenshot("context-menu");
	key(app.id, "Download L");
	key(app.id, 36);
	await save(app.id);
	const file = join(Downloads, name);
	await until("the file", () => existsSync(file) && readFileSync(file, "utf8") === "linked");
	rmSync(file);
	await close(app);
});

// ---- opening, in a widget's frame

/** Takes the files an input or a drop of the widget gives, and says what they are. */
const TAKES = `
	window.taken = [];
	window.describe = async (files) => Promise.all([...files].map(async (f) => ({ name: f.name, path: f.webkitRelativePath, size: f.size, text: f.size < 1000 ? await f.text() : "" })));
	const stage = document.querySelector("#stage");
	stage.innerHTML = '<input type=file id=one><input type=file id=many multiple><input type=file id=dir webkitdirectory>';
	for (const input of stage.querySelectorAll("input")) {
		input.onchange = async () => { window.files = [...input.files]; window.taken.push(await describe(input.files)); };
		input.oncancel = () => window.taken.push("cancelled");
	}`;
const taken = (count = 1) => until("the files", async () => { const all = await pi.frame("return window.taken"); return all.length >= count && all.at(-1); });

test("a widget opens a workbook, changes it and saves it over itself", async () => {
	const app = await start();
	const folder = temp();
	const book = join(folder, "Prüfung 2026.xlsx");
	mkdirSync(join(folder, "x/xl"), { recursive: true });
	writeFileSync(join(folder, "x/[Content_Types].xml"), "<Types/>");
	writeFileSync(join(folder, "x/xl/workbook.xml"), "<workbook/>".repeat(500));
	assert.equal(sh("sh", "-c", `cd "$1/x" && zip -qr "$2" . && rm -rf "$1/x"`, "sh", folder, book).code, 0);
	const before = readFileSync(book);
	chmodSync(book, 0o640);
	const born = statSync(book).birthtimeMs;
	await pi.widget();
	await pi.frame(TAKES);
	screenshot("widget");
	await clickIn(app, "#one");
	await pick(app.id, book);
	const [file] = await taken();
	assert.equal(file.name.normalize(), "Prüfung 2026.xlsx");
	assert.equal(file.size, before.length);
	// A comment at a zip's end: other bytes, still a zip.
	await pi.frame(`const f = window.files[0]; const bytes = new Uint8Array(await f.arrayBuffer()); const comment = new TextEncoder().encode("changed in the widget");
		new DataView(bytes.buffer).setUint16(bytes.length - 2, comment.length, true); download(new Blob([bytes, comment], { type: f.type }), f.name)`);
	await save(app.id, { replace: true, shot: "save-over" });
	await until("the new bytes", () => readFileSync(book).length === before.length + 21);
	assert.match(sh("unzip", "-z", book).out, /changed in the widget/);
	assert.equal(sh("unzip", "-tq", book).code, 0);
	assert.deepEqual(readdirSync(folder).map((file) => file.normalize()), ["Prüfung 2026.xlsx"], "nothing beside it");
	const now = statSync(book);
	console.log("saved over: mode", (now.mode & 0o777).toString(8), "made", now.birthtimeMs === born ? "when the first was" : "now", sh("xattr", "-l", book).out.trim());
	// Slices of the file itself while it is written over: the new one is whole before it takes the place.
	await pi.frame(`window.taken = []`);
	const big = join(folder, "big.bin");
	writeFileSync(big, Buffer.alloc(30_000_000, "a"));
	await clickIn(app, "#one");
	await pick(app.id, big);
	await taken();
	await pi.frame(`const f = window.files[0]; download(new Blob(["head", f.slice(4, f.size)]), f.name)`);
	await save(app.id, { replace: true });
	await until("the new bytes", () => readFileSync(big).subarray(0, 5).toString() === "heada");
	assert.equal(statSync(big).size, 30_000_000);
	assert.ok(readFileSync(big).subarray(4).every((byte) => byte === 97));
	await close(app);
});

test("files in Documents, on the Desktop and in Downloads: what macOS asks", async () => {
	const app = await start();
	const asked = () => sh("osascript", "-e", 'tell application "System Events" to tell process "UserNotificationCenter" to get value of static texts of window 1').out.trim();
	const seen = {};
	await pi.widget();
	for (const place of ["Documents", "Desktop", "Downloads"]) {
		const file = join(homedir(), place, `pi-app-test-${app.id}.txt`);
		writeFileSync(file, "before");
		await pi.frame(TAKES);
		const look = setInterval(() => { const text = asked(); if (/would like/.test(text)) seen[place] = text; }, 500);
		try {
			await clickIn(app, "#one");
			await pick(app.id, file);
			assert.equal((await taken())[0].text, "before");
			await pi.frame(`download(new Blob(["after"]), window.files[0].name)`);
			await save(app.id, { replace: true });
			await has(file, "after");
			// And one that was not there.
			await pi.frame(`download(new Blob(["new"]), "new-" + window.files[0].name)`);
			await save(app.id);
			await has(join(homedir(), place, `new-pi-app-test-${app.id}.txt`), "new");
		} finally {
			clearInterval(look);
			sh("sh", "-c", `rm -f ~/${place}/*pi-app-test-*`);
		}
	}
	console.log("macOS asked:", seen);
	await close(app);
});

test("several files, a folder, none", async () => {
	const app = await start();
	const folder = join(temp(), "Ordner");
	mkdirSync(join(folder, "tief"), { recursive: true });
	for (const [name, text] of [["a.txt", "A"], ["b – ü.txt", "B"], ["tief/c.txt", "C"]]) writeFileSync(join(folder, name), text);
	await pi.widget();
	await pi.frame(TAKES);
	await clickIn(app, "#many");
	await until("the picker", () => ui(app.id, "count sheets of window 1") !== "0");
	const { goTo } = await import("./screen.mjs");
	await goTo(app.id, join(folder, "a.txt"));
	key(app.id, "a", "command");
	key(app.id, 36);
	const many = await taken();
	assert.deepEqual(many.filter((f) => f.text).map((f) => f.text).sort().slice(0, 2), ["A", "B"]);
	await clickIn(app, "#dir");
	await pick(app.id, folder);
	const all = await taken(2);
	assert.deepEqual(all.map((f) => [f.path.normalize(), f.text]).sort(), [["Ordner/a.txt", "A"], ["Ordner/b – ü.txt", "B"], ["Ordner/tief/c.txt", "C"]]);
	await clickIn(app, "#one");
	await panel(app.id, "Cancel");
	await until("the picker gone", () => ui(app.id, "count sheets of window 1") === "0" || (key(app.id, 53), false));
	assert.equal(await taken(3), "cancelled");
	await close(app);
});

/** A film of 3 GB: its frames lie behind 3 GB of nothing, which take no place on the disk. */
function longFilm(path) {
	const small = `${path}.small.mp4`;
	tool("film", small);
	const bytes = readFileSync(small);
	const boxes = {};
	for (let at = 0; at < bytes.length; ) {
		let size = bytes.readUInt32BE(at);
		if (size === 1) size = Number(bytes.readBigUInt64BE(at + 8));
		if (size === 0) size = bytes.length - at;
		boxes[bytes.toString("latin1", at + 4, at + 8)] = { at, bytes: Buffer.from(bytes.subarray(at, at + size)) };
		at += size;
	}
	const [ftyp, moov, mdat] = [boxes.ftyp.bytes, boxes.moov.bytes, boxes.mdat];
	const hole = 3 * 1024 ** 3;
	const start = ftyp.length + moov.length + hole;
	// Where the samples are: each address moves with them.
	for (let at = moov.indexOf("stco"); at > 0; at = moov.indexOf("stco", at + 4))
		for (let n = 0; n < moov.readUInt32BE(at + 8); n++) moov.writeUInt32BE(moov.readUInt32BE(at + 12 + 4 * n) - mdat.at + start, at + 12 + 4 * n);
	const free = Buffer.alloc(16);
	free.writeUInt32BE(1, 0);
	free.write("free", 4);
	free.writeBigUInt64BE(BigInt(hole), 8);
	writeFileSync(path, "");
	truncateSync(path, start);
	const file = openSync(path, "r+");
	writeSync(file, Buffer.concat([ftyp, moov, free]), 0, undefined, 0);
	writeSync(file, mdat.bytes, 0, undefined, start);
	closeSync(file);
	rmSync(small);
	return statSync(path).size;
}

test("a film of 3 GB plays and is read in slices, without coming into memory", async () => {
	const app = await start();
	const film = join(temp(), "long.mp4");
	const size = longFilm(film);
	await pi.widget();
	await pi.frame(TAKES);
	/** The memory of the app and WebKit's processes, in MB, the most of each seen while `work` ran. */
	const most = {};
	const look = () => {
		for (const line of sh("sh", "-c", "ps -axo rss=,comm= | grep -E 'com.apple.WebKit|/pi-app$'").out.trim().split("\n")) {
			const [, rss, name] = /^\s*(\d+) .*?([^/]*)$/.exec(line) ?? [];
			if (name) most[name] = Math.max(most[name] ?? 0, Math.round(rss / 1024));
		}
	};
	look();
	console.log("memory before, MB:", { ...most });
	const watch = setInterval(look, 300);
	try {
		await clickIn(app, "#one");
		await pick(app.id, film);
		assert.equal((await taken())[0].size, size);
		const played = await pi.frame(
			`const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(window.files[0]); document.querySelector("#stage").append(v);
			await new Promise((resolve, reject) => { v.onloadeddata = resolve; v.onerror = () => reject(new Error("video: " + v.error.message)); });
			await v.play();
			await new Promise((resolve) => { v.ontimeupdate = () => v.currentTime > 0.7 && resolve(); });
			const c = document.createElement("canvas"); c.width = 320; c.height = 240; const g = c.getContext("2d"); g.drawImage(v, 0, 0);
			v.currentTime = 0.1; await new Promise((resolve) => v.onseeked = resolve);
			return { width: v.videoWidth, duration: v.duration, pixel: [...g.getImageData(160, 120, 1, 1).data] }`, 60000);
		screenshot("film");
		console.log("the film:", played);
		assert.equal(played.width, 320);
		assert.ok(Math.abs(played.duration - 2) < 0.2);
		const [r, green, b] = played.pixel;
		assert.ok(green > 150 && r < 90 && b < 110, `a frame of its color: ${played.pixel}`);
		const read = await pi.frame(
			`const f = window.files[0], part = 32 * 1024 * 1024; let sum = 0, started = performance.now();
			for (let at = 0; at < f.size; at += part) sum += (await f.slice(at, at + part).arrayBuffer()).byteLength;
			return { sum, seconds: Math.round((performance.now() - started) / 100) / 10 }`, 120000);
		assert.equal(read.sum, size);
		console.log("read all of it in", read.seconds, "s");
	} finally {
		clearInterval(watch);
	}
	console.log("memory at most, MB:", most);
	for (const [name, mb] of Object.entries(most)) assert.ok(mb < 1200, `${name}: ${mb} MB`);
	rmSync(film);
	await close(app);
});

// ---- drops from the Finder

/** A Finder window with `folder`, beside the app's: on macOS 26 none is narrower than 500. */
async function finder(app, folder) {
	ui(app.id, "set position of window 1 to {505, 40}");
	ui(app.id, "set size of window 1 to {515, 640}");
	const done = sh("osascript", "-e", `tell application "Finder"\nclose windows\nset w to make new Finder window to (POSIX file "${folder}" as alias)\nset current view of w to icon view\nset bounds of w to {0, 60, 420, 460}\nactivate\nend tell`);
	assert.equal(done.code, 0, done.out);
	const pid = sh("pgrep", "-x", "Finder").out.trim();
	return async (name, to, all = false) => {
		sh("osascript", "-e", 'tell application "Finder" to activate');
		const [x, y, w, h] = (await until(`${name} in the Finder`, () => tool("find", pid, name))).split(" ").map(Number);
		if (all) sh("osascript", "-e", 'tell application "System Events" to keystroke "a" using command down');
		await never("time to select", () => false, 300);
		tool("drag", x + w / 2, y + Math.min(h / 2, 30), to.x, to.y);
	};
}

test("files and folders dropped from the Finder, on the page and on a widget", async () => {
	const app = await start();
	const folder = temp();
	mkdirSync(join(folder, "Mappe"));
	writeFileSync(join(folder, "Mappe/inside.txt"), "I");
	writeFileSync(join(folder, "one.txt"), "1");
	writeFileSync(join(folder, "two.txt"), "2");
	const drag = await finder(app, folder);
	await pi.widget();
	const TAKE = `window.dropped = undefined; document.ondragover = (e) => e.preventDefault(); document.ondrop = async (e) => { e.preventDefault();
		const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).map((e) => e && [e.name, e.isDirectory]); const files = [...e.dataTransfer.files];
		window.dropped = { entries, files: await Promise.all(files.map(async (f) => [f.name, await f.text().catch((e) => e.name)])) }; }`;
	await pi.frame(TAKE);
	const onWidget = async () => { const at = await place(app.id, "b", true); return { x: at.x + 60, y: at.y + 200 }; };
	await drag("one.txt", await onWidget());
	const one = await until("the drop", () => pi.frame("return window.dropped"));
	assert.deepEqual(one, { entries: [["one.txt", false]], files: [["one.txt", "1"]] });
	screenshot("dropped");
	await pi.frame("window.dropped = undefined");
	await drag("one.txt", await onWidget(), true);
	const all = await until("the drop", () => pi.frame("return window.dropped"));
	console.log("dropped together:", JSON.stringify(all));
	assert.deepEqual(all.entries.sort(), [["Mappe", true], ["one.txt", false], ["two.txt", false]]);
	assert.ok(all.files.some(([name, text]) => name === "two.txt" && text === "2"));
	// On the page itself.
	await put(`<p id=here style="height:300px">here`);
	await pi.page(TAKE);
	const here = await place(app.id, "#here");
	await drag("two.txt", here);
	assert.ok((await until("the drop", () => pi.page("return window.dropped"))).files.some(([name, text]) => name === "two.txt" && text === "2"));
	await close(app);
});

test("a drop nobody takes does nothing", async () => {
	const app = await start();
	const folder = temp();
	writeFileSync(join(folder, "page.html"), "<h1>a local page</h1>");
	const drag = await finder(app, folder);
	await pi.widget();
	await pi.page("window.still = 1");
	await pi.frame("window.still = 2");
	const [from, asked] = [pi.requests.length, other.requests.length];
	const at = await place(app.id, "b", true);
	await drag("page.html", { x: at.x + 60, y: at.y + 200 });
	await never("a request", () => pi.requests.length > from, 2000);
	await put(`<p id=here style="height:300px">here`);
	await drag("page.html", await place(app.id, "#here"));
	await never("a request", () => pi.requests.length > from || other.requests.length > asked, 2000);
	screenshot("drop-not-taken");
	assert.equal(await pi.page("return window.still"), 1, "the page is the same");
	assert.equal(ui(app.id, "count windows"), "1");
	assert.equal(tool("front") === "com.apple.Safari", false);
	await close(app);
});

// ---- what a widget may use

test("WebCodecs, workers and WebAssembly in a widget's frame", async () => {
	const app = await start();
	await pi.widget();
	const can = await pi.frame(`
		const out = { secure: isSecureContext, origin: String(self.origin) };
		const tell = async (name, work) => { try { out[name] = await Promise.race([work(), new Promise((_, no) => setTimeout(() => no(new Error("no answer in 8 s")), 8000))]); } catch (error) { out[name] = "no: " + error; } };
		await tell("worker", () => new Promise((resolve, reject) => { const w = new Worker(URL.createObjectURL(new Blob(["onmessage = (e) => postMessage(e.data * 2)"]))); w.onmessage = (e) => resolve(e.data === 42 ? "yes" : e.data); w.onerror = (e) => reject(new Error(e.message || "error")); w.postMessage(21); }));
		await tell("wasm", async () => { const bytes = Uint8Array.of(0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11); const { instance } = await WebAssembly.instantiate(bytes); return instance.exports.add(40, 2) === 42 ? "yes" : "wrong"; });
		await tell("wasm in a worker", () => new Promise((resolve, reject) => { const w = new Worker(URL.createObjectURL(new Blob(["WebAssembly.compile(Uint8Array.of(0,97,115,109,1,0,0,0)).then(() => postMessage('yes'), (e) => postMessage(String(e)))"]))); w.onmessage = (e) => resolve(e.data); w.onerror = (e) => reject(new Error(e.message || "error")); }));
		await tell("webcodecs", async () => {
			let chunks = [], config, frames = 0;
			const encoder = new VideoEncoder({ output: (c, m) => { chunks.push(c); config ??= m.decoderConfig; }, error: (e) => out.encoder = String(e) });
			encoder.configure({ codec: "avc1.42001f", width: 320, height: 240, avc: { format: "avc" } });
			const canvas = new OffscreenCanvas(320, 240); canvas.getContext("2d").fillRect(0, 0, 320, 240);
			for (let i = 0; i < 10; i++) { const f = new VideoFrame(canvas, { timestamp: i * 33333 }); encoder.encode(f); f.close(); }
			await encoder.flush();
			const decoder = new VideoDecoder({ output: (f) => { frames++; f.close(); }, error: (e) => out.decoder = String(e) });
			decoder.configure(config); chunks.forEach((c) => decoder.decode(c)); await decoder.flush();
			return "yes, " + chunks.length + " encoded, " + frames + " decoded";
		});
		await tell("audio codecs", async () => typeof AudioDecoder + " " + typeof AudioEncoder);
		await tell("media recorder", async () => typeof MediaRecorder);
		await tell("save picker", async () => typeof showSaveFilePicker);
		return out;`, 60000);
	console.log("in a widget's frame:", can);
	assert.equal(can.worker, "yes");
	assert.equal(can.wasm, "yes");
	assert.match(can.webcodecs, /^yes/);
	await close(app);
});
