// Files of the person's computer, from a page built as Pi's window with a widget: the widget in a sandboxed frame under Pi's
// own policy, saving through the page around it.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { alive, answerSave, app, appFolder, ask, cleanUp, closed, dialogOf, installed, leftovers, logging, memoryOf, noticeOf, obj, opened, pressIn, probe, processes, saveDialog, serve, sleep, textIn, uninstall, until, windowsOf, work } from "./lib.mjs";
import { widgetRoutes } from "./widget.mjs";

const servers = [];
afterEach(async () => {
	await cleanUp();
	for (const s of servers.splice(0)) await s.stop();
});
after(() => assert.deepEqual(leftovers(), []));

async function widgetApp({ routes = {}, exe, env, args } = {}) {
	const s = await serve({ ...widgetRoutes, ...routes });
	servers.push(s);
	const a = app({ url: `${s.base}/at/x` });
	await installed(a, { exe });
	const o = await opened(a.id, { debug: true, env, args });
	await o.page.is("/at/x");
	await until("the widget", () => o.page.run("ready"));
	await sleep(1000); // the browser learns only after a moment where the frame lies
	const frame = async (code) => { const { ok, error } = await o.page.run(`inFrame(${JSON.stringify(code)})`); if (error) throw new Error(error); return ok; };
	return { ...o, id: a.id, server: s, frame };
}
const click = async (page, x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
async function choose(w, ...paths) {
	await click(w.page, 40, 20);
	const own = processes().filter((p) => p.command.includes(w.id)).map((p) => p.pid);
	const box = await until("the Open dialog", () => ask("windows", 0, "#32770").find((d) => own.includes(d.pid)));
	await sleep(400);
	probe("pick", box.hwnd, paths.length > 1 ? paths.map((p) => `"${p}"`).join(" ") : paths[0]);
	await until("the files", () => w.frame(`return files.length === ${paths.length} && how === "opened"`));
}
async function drop(w, x, y, ...paths) {
	const data = { items: [], files: paths, dragOperationsMask: 1 };
	for (const type of ["dragEnter", "dragOver", "drop"]) await w.page.send("Input.dispatchDragEvent", { type, x, y, data });
}
const folder = (name) => { const f = join(work, name); mkdirSync(f); return f; };
const onlyIn = (path, ...names) => assert.deepEqual(readdirSync(path).sort(), names.sort());
const kept = (id) => JSON.parse(readFileSync(join(appFolder(id), "window.json"), "utf8")).folder;

test("open a workbook, change it, save it over the same file; the folder is kept", async () => {
	const w = await widgetApp(), place = folder("tables ü"), file = join(place, "Büdget 2026.xlsx");
	const before = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(300000, 7)]);
	writeFileSync(file, before);
	await choose(w, file);
	await w.frame(`const bytes = new Uint8Array(await files[0].arrayBuffer()); bytes[10] = 99; save(new Blob([bytes], { type: files[0].type }), files[0].name);`);
	let box = await saveDialog(w.id);
	assert.equal(readFileSync(file).compare(before), 0, "nothing before the answer");
	assert.match(await answerSave(box, file), /^Büdget 2026(\.xlsx)?$/, "the suggested name; Windows may be set to hide its ending");
	const question = await until("replace?", () => dialogOf(w.pid, "Confirm Save As"));
	assert.equal(readFileSync(file).compare(before), 0);
	pressIn(question, "Yes");
	await until("saved", () => readFileSync(file)[10] === 99);
	assert.deepEqual([statSync(file).size, readFileSync(file)[11]], [before.length, 7]);
	await until("no file beside it", () => readdirSync(place).length === 1);
	assert.equal(kept(w.id), place);
	assert.equal(noticeOf(w.now()), null);
	assert.equal(await w.page.run("location.pathname"), "/at/x");
	await closed(w.id);
	// Opened again: the dialog starts where the last file went, so a bare name lands there.
	const again = await opened(w.id, { debug: true });
	await until("the widget", () => again.page.run("ready").catch(() => false));
	await again.page.run(`inFrame('save(new Blob(["second"]), "notes.txt")')`);
	box = await saveDialog(w.id);
	await answerSave(box, "notes.txt");
	await until("saved there", () => existsSync(join(place, "notes.txt")) && readFileSync(join(place, "notes.txt"), "utf8") === "second");
	onlyIn(place, "Büdget 2026.xlsx", "notes.txt");
	const zone = (() => { try { return readFileSync(`${join(place, "notes.txt")}:Zone.Identifier`, "utf8"); } catch { return "none"; } })();
	console.log(`Mark of the Web on a saved file: ${zone.replace(/\s+/g, " ")}`);
	await closed(w.id);
});

test("Cancel saves nothing, No to replacing goes back, several saves come one after the other", async () => {
	const w = await widgetApp(), place = folder("cancelled"), file = join(place, "a.txt");
	writeFileSync(file, "old");
	await w.frame(`save(new Blob(["one"]), "a.txt"); await new Promise((r) => setTimeout(r, 300)); save(new Blob(["two"]), "b.txt");`);
	let box = await saveDialog(w.id);
	await answerSave(box, file);
	pressIn(await until("replace?", () => dialogOf(w.pid, "Confirm Save As")), "No");
	await until("back in the dialog", () => !dialogOf(w.pid, "Confirm Save As"));
	assert.equal(ask("windows", w.pid, "#32770").length, 1, "one dialog at a time");
	pressIn(dialogOf(w.pid, "Save As"), "Cancel");
	box = await until("the second", () => { const d = dialogOf(w.pid, "Save As"); return d && d.hwnd !== box.hwnd ? d : null; });
	assert.match(await answerSave(box, join(place, "b.txt")), /^b(\.txt)?$/);
	await until("the second is saved", () => existsSync(join(place, "b.txt")) && readFileSync(join(place, "b.txt"), "utf8") === "two");
	assert.equal(readFileSync(file, "utf8"), "old");
	await sleep(300);
	onlyIn(place, "a.txt", "b.txt");
	await closed(w.id);
});

test("a save that fails says so; the old file stays whole and no half one is left", async () => {
	let cut = false;
	const w = await widgetApp({ routes: { "/slow": (_, res) => { res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="big.bin"', "content-length": 4_000_000 }); res.write(Buffer.alloc(1_000_000, 1)); setTimeout(() => { cut = true; res.destroy(); }, 1500); } } });
	const place = folder("fails"), file = join(place, "book.xlsx");
	writeFileSync(file, "old and whole");
	// Open in another program that shares it for reading only, as Excel does.
	const holder = spawn(join(obj, "probe.exe"), ["hold", file], { stdio: ["pipe", "pipe", "ignore"] });
	await new Promise((done) => holder.stdout.once("data", done));
	await w.frame(`save(new Blob(["new"]), "book.xlsx")`);
	await answerSave(await saveDialog(w.id), file);
	const replace = await until("an answer", () => dialogOf(w.pid, "Confirm Save As") ?? dialogOf(w.pid, "Not saved"));
	if (replace.title === "Confirm Save As") {
		// Windows' own dialog may itself refuse a file in use before the launcher tries.
		pressIn(replace, "Yes");
	}
	const words = await until("the words", () => { const d = ask("windows", w.pid, "#32770").find((x) => /Not saved|Save As/.test(x.title) && /open in another|in use|not saved/i.test(textIn(x))); return d; });
	console.log(`a file in use: ${textIn(words).split("\n").find((l) => /open in another|in use|not saved/i.test(l))}`);
	pressIn(words, "OK");
	await sleep(300);
	const still = dialogOf(w.pid, "Save As");
	if (still) pressIn(still, "Cancel");
	assert.equal(readFileSync(file, "utf8"), "old and whole");
	holder.stdin.end("\n");
	await until("nothing beside it", () => readdirSync(place).length === 1);

	// The connection breaks off in the middle of a download over an old file.
	await w.page.run("void (location.href = '/slow')");
	await answerSave(await until("the Save dialog", () => dialogOf(w.pid, "Save As")), file);
	pressIn(await until("replace?", () => dialogOf(w.pid, "Confirm Save As")), "Yes");
	const broken = await until("the words", () => dialogOf(w.pid, "Not saved"), 20000);
	assert.ok(cut);
	assert.ok(!dialogOf(w.pid, "Save As"), "begun again by the browser, not asked again");
	assert.match(textIn(broken), /"book\.xlsx" was not saved\. The connection to the Pi broke off\./);
	pressIn(broken, "OK");
	assert.equal(readFileSync(file, "utf8"), "old and whole");
	await until("nothing beside it", () => readdirSync(place).length === 1);

	// A folder that may not be written to.
	const locked = folder("locked");
	execFileSync("icacls", [locked, "/deny", "*S-1-1-0:(AD,WD)"]);
	try {
		await w.frame(`save(new Blob(["new"]), "c.txt")`);
		await answerSave(await saveDialog(w.id), join(locked, "c.txt"));
		const refused = await until("the words", () => ask("windows", w.pid, "#32770").find((x) => /permission|not saved/i.test(textIn(x))));
		console.log(`a locked folder: ${textIn(refused).split("\n").find((l) => /permission|not saved/i.test(l))}`);
		pressIn(refused, ask("find", refused.hwnd, "").some((e) => e.name === "No") ? "No" : "OK");
		await sleep(300);
		const open = dialogOf(w.pid, "Save As");
		if (open) pressIn(open, "Cancel");
	} finally {
		execFileSync("icacls", [locked, "/remove:d", "*S-1-1-0"]);
	}
	onlyIn(locked);
	await closed(w.id);
});

test("closing while a file is saved asks; a removal does not wait for a dialog", async () => {
	const w = await widgetApp({ routes: { "/slow": (_, res) => { res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="big.bin"', "content-length": 4_000_000 }); res.write(Buffer.alloc(1_000_000, 1)); } } });
	const place = folder("closing");
	await w.page.run("void (location.href = '/slow')");
	await answerSave(await saveDialog(w.id), join(place, "big.bin"));
	await until("it runs", () => readdirSync(place).length > 0);
	await sleep(500);
	probe("post", w.window.hwnd, 0x10, 0);
	let box = await until("the question", () => ask("windows", w.pid, "#32770").find((d) => /still being saved/.test(textIn(d))));
	pressIn(box, "No");
	await sleep(500);
	assert.ok(alive(w.pid));
	probe("post", w.window.hwnd, 0x10, 0);
	box = await until("the question", () => ask("windows", w.pid, "#32770").find((d) => /still being saved/.test(textIn(d))));
	pressIn(box, "Yes");
	await until("closed", () => !alive(w.pid));
	await until("no half file", () => readdirSync(place).length === 0, 5000);
	const again = await opened(w.id, { debug: true });
	await until("the widget", () => again.page.run("ready").catch(() => false));
	await again.page.run(`inFrame('save(new Blob(["x"]), "x.txt")')`);
	await saveDialog(w.id);
	const begun = Date.now();
	assert.equal((await uninstall(w.id, undefined, "--known")).ok, true);
	assert.ok(Date.now() - begun < 9000 && !alive(again.pid), `removed with the dialog open: ${Date.now() - begun} ms`);
});

test("drops: into the zone, outside it, on a page that takes none, several, a folder", async () => {
	const w = await widgetApp(), place = folder("dropped"), files = ["eins ü.txt", "two.txt", "three.html"].map((n) => join(place, n));
	files.forEach((f, i) => { writeFileSync(f, `content ${i}`); });
	const count = w.server.requests.length;
	await drop(w, 250, 60, files[0]);
	await until("dropped", () => w.frame(`return how === "dropped" && files.length === 1`));
	assert.deepEqual(await w.frame("return [files[0].name, await files[0].text()]"), ["eins ü.txt", "content 0"]);
	await drop(w, 250, 60, ...files);
	await until("all", () => w.frame("return files.length === 3"));
	assert.deepEqual(await w.frame("return Promise.all(files.map((f) => f.text()))"), ["content 0", "content 1", "content 2"]);
	await w.page.run("window.stays = 1");
	await w.frame("globalThis.stays = 1; files = []");
	for (const [what, x, y] of [["the widget outside its zone", 250, 200], ["the page around it", 100, 320]]) {
		await drop(w, x, y, files[2]);
		await sleep(700);
		assert.deepEqual([await w.page.run("[window.stays, location.pathname]"), await w.frame("return [globalThis.stays, files.length]")], [[1, "/at/x"], [1, 0]], what);
		assert.equal(noticeOf(w.now()), null, what);
		assert.deepEqual(ask("windows", w.pid).map((x_) => x_.class), [`badlogic.PiApps.${w.id}`], `${what}: no further window`);
	}
	assert.equal(w.server.requests.length, count, "nothing went to the server");
	await closed(w.id);
});

test("a file of 3 GB: opened, dropped, read in slices and played, without going into memory", { timeout: 180000 }, async () => {
	const w = await widgetApp({ args: "--autoplay-policy=no-user-gesture-required" }), place = folder("large"), film = join(place, "film.webm");
	// A short film of the widget's own making, saved, then lengthened to 3 GB by empty space that takes no room on the disk.
	await w.frame(`const c = document.createElement("canvas"); c.width = 320; c.height = 180; const g = c.getContext("2d"); const r = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm" }); const parts = []; r.ondataavailable = (e) => parts.push(e.data);
		const end = new Promise((d) => { r.onstop = d; }); r.start(); for (let i = 0; i < 60; i++) { g.fillStyle = "hsl(" + i * 6 + " 90% 50%)"; g.fillRect(0, 0, 320, 180); await new Promise((d) => setTimeout(d, 33)); } r.stop(); await end; save(new Blob(parts), "film.webm");`);
	await answerSave(await saveDialog(w.id), film);
	await until("the film", () => existsSync(film) && statSync(film).size > 1000);
	await sleep(300);
	const size = 3 * 1024 ** 3, end = statSync(film).size;
	execFileSync("fsutil", ["sparse", "setflag", film]);
	const f = openSync(film, "r+");
	ftruncateSync(f, size);
	writeSync(f, "THE END", size - 7);
	closeSync(f);
	const idle = memoryOf(w.id), most = { opened: 0, dropped: 0 };
	for (const way of ["opened", "dropped"]) {
		await w.frame("files = []; how = ''");
		const begun = Date.now();
		if (way === "opened") await choose(w, film);
		else { await drop(w, 250, 60, film); await until("dropped", () => w.frame("return how === 'dropped' && files.length === 1")); }
		const took = Date.now() - begun;
		assert.deepEqual(await w.frame(`const f = files[0]; return [f.size, await f.slice(-7).text(), (await f.slice(${end - 10}, ${end - 10} + 8 * 1048576).arrayBuffer()).byteLength]`), [size, "THE END", 8 * 1048576]);
		await w.frame(`globalThis.reading = (async () => { let n = 0; const f = files[0], b = performance.now(); for (let at = 0; at < 1073741824; at += 8388608) n += (await f.slice(at, at + 8388608).arrayBuffer()).byteLength; return [n, Math.round(performance.now() - b)]; })()`);
		for (let i = 0; i < 4; i++) most[way] = Math.max(most[way], memoryOf(w.id));
		const [read, ms] = await w.frame("return globalThis.reading");
		assert.equal(read, 1024 ** 3);
		const played = await w.frame(`const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(files[0]); document.body.append(v); await v.play(); await new Promise((d) => setTimeout(d, 900)); const r = [v.videoWidth, v.currentTime]; v.remove(); return r;`);
		assert.ok(played[0] === 320 && played[1] > 0.3, `it plays: ${played}`);
		console.log(`${way}: ${took} ms with the dialog; 1 GB in slices of 8 MB in ${ms} ms; ${idle} MB before, ${most[way]} MB at most while reading; played to ${played[1].toFixed(2)} s`);
		assert.ok(most[way] - idle < 700, "far from the file's 3 GB");
	}
	await closed(w.id);
});

test("a widget's frame saves, opens, asks for and reaches nothing by itself", async () => {
	const log = join(work, "frame.log"), w = await widgetApp({ exe: logging, env: { PI_TEST_OPEN_LOG: log }, args: "--use-fake-device-for-media-stream" });
	const other = await serve({ "*": "elsewhere" });
	servers.push(other);
	// Each as a script does it and as a click does it: a click is what most of these wait for.
	const tries = {
		"a download": `const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["x"])); a.download = "own.txt"; document.body.append(a); a.click();`,
		"a window": `return String(window.open("${other.base}/open"));`,
		"a link to a new window": `const a = document.createElement("a"); a.href = "${other.base}/blank"; a.target = "_blank"; document.body.append(a); a.click();`,
		"the page around it": `const a = document.createElement("a"); a.href = "${other.base}/top"; a.target = "_top"; document.body.append(a); a.click();`,
		"mail": `const a = document.createElement("a"); a.href = "mailto:a@example.com"; document.body.append(a); a.click();`,
		"another program": `const a = document.createElement("a"); a.href = "ms-calculator:"; document.body.append(a); a.click();`,
		"the page around it by script": `try { top.location = "${other.base}/top2"; } catch (e) { return e.name; }`,
	};
	await w.page.run("window.stays = 1");
	for (const [what, code] of Object.entries(tries)) {
		await w.frame(code).catch(() => {});
		await sleep(150);
		await w.frame(`zone.onclick = async () => { ${code} }; `);
		await click(w.page, 250, 80);
		await sleep(400);
		await w.frame("zone.onclick = null");
		assert.equal(await w.page.run("window.stays"), 1, `${what}: the page stays`);
		assert.deepEqual(ask("windows", w.pid).map((x) => x.class), [`badlogic.PiApps.${w.id}`], `${what}: no dialog, no window`);
		assert.deepEqual([existsSync(log), other.requests], [false, []], `${what}: nothing opened or requested`);
	}
	for (const kind of ["audio", "video"]) {
		const code = `return navigator.mediaDevices ? navigator.mediaDevices.getUserMedia({ ${kind}: true }).then(() => "yes", (e) => e.name) : "no mediaDevices"`;
		const got = await w.frame(code);
		assert.match(got, /^(NotAllowedError|SecurityError|no mediaDevices)$/, kind);
	}
	await closed(w.id);
});

test("what a widget's frame can compute with", async () => {
	const w = await widgetApp();
	const can = await w.frame(`
		const out = { secure: isSecureContext, codecs: typeof VideoDecoder + " " + typeof VideoEncoder, isolated: crossOriginIsolated };
		const module = new Uint8Array([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);
		out.wasm = (await WebAssembly.instantiate(module)).instance.exports.add(40, 2);
		const worker = new Worker(URL.createObjectURL(new Blob(["onmessage = async (e) => { const m = await WebAssembly.instantiate(e.data[0]); postMessage([m.instance.exports.add(1, 2), typeof VideoDecoder, await e.data[1].slice(0, 3).text()]); }"])));
		out.worker = await new Promise((d) => { worker.onmessage = (e) => d(e.data); worker.onerror = (e) => d("error " + e.message); worker.postMessage([module, new File(["abcdef"], "f")]); });
		if (typeof VideoEncoder === "function") { const chunks = []; const e = new VideoEncoder({ output: (c) => chunks.push(c.byteLength), error: (x) => { out.encodeError = String(x); } }); e.configure({ codec: "vp8", width: 64, height: 64 }); const f = new VideoFrame(new OffscreenCanvas(64, 64).getContext("2d").canvas, { timestamp: 0 }); e.encode(f); f.close(); await e.flush(); out.encoded = chunks.length; }
		return out;`).catch((e) => String(e));
	console.log(JSON.stringify(can));
	assert.equal(can.wasm, 42);
	assert.deepEqual(can.worker.slice?.(0, 1), [3]);
	assert.equal(can.worker[2], "abc");
	await closed(w.id);
});
