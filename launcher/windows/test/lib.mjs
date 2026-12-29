// What the tests share: apps named "PiTest…" on this PC's real Desktop and Start menu, removed again after each test.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

export const obj = join(import.meta.dirname, "..", "obj");
export const shipped = process.env.PI_APP_EXE ?? join(obj, "pi-app.exe"); // the exe that ships
export const logging = join(obj, "pi-app-log.exe"); // the same, writing down what it would open in the browser
// On a build machine the test build is what drives a page (test/log-open.h says why); here it is the exe that ships.
export const ownArguments = !!process.env.PI_TEST_OWN_ARGUMENTS;
export const work = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-apps-test-"))); // no short name such as RUNNER~1
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

export const probe = (...args) => execFileSync(join(obj, "probe.exe"), args.map(String), { encoding: "utf8", maxBuffer: 1 << 26 });
export const ask = (...args) => JSON.parse(probe(...args));
export const folders = ask("folders");
export const root = join(folders.local, "Pi Apps");
export const startMenu = join(folders.programs, "Pi Apps");
export const appFolder = (id) => join(root, "apps", id);
export const launchers = () => (existsSync(join(root, "launcher")) ? readdirSync(join(root, "launcher")) : []);
export const hashOf = (exe) => sha(readFileSync(exe)).slice(0, 16);

// Pictures of the whole screen, on a build machine only: anywhere else it is someone's.
export function picture(name) {
	if (!process.env.PI_TEST_REAL_INPUT) return;
	mkdirSync(join(obj, "pictures"), { recursive: true });
	const file = join(obj, "pictures", `${name.replace(/[^\w .-]+/g, "-").slice(0, 80)}.png`);
	spawnSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $s = [Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $b.Size); $b.Save('${file}')`]);
}
// What was on the screen when a test waited in vain.
let looks = 0;
function look(what) {
	if (!process.env.PI_TEST_REAL_INPUT || looks >= 40) return;
	picture(`waited ${++looks} ${what}`);
	const windows = ask("windows", 0).filter((w) => w.rect[2] > 0).map((w) => `${w.pid} ${w.class} "${w.title}" ${w.rect}${w.foreground ? " in front" : ""}`);
	console.log(`waited in vain (${looks}) for "${what}":\n  ${windows.join("\n  ")}`);
}

export async function until(what, test, ms = 15000) {
	const end = Date.now() + ms;
	for (;;) {
		const got = await test();
		if (got) return got;
		if (Date.now() > end) {
			look(what);
			throw new Error(`Waited ${ms} ms for: ${what}`);
		}
		await sleep(50);
	}
}

export function icon(color = [40, 90, 230]) {
	const size = 32, dib = Buffer.alloc(40 + size * size * 4 + size * 4), head = Buffer.alloc(22);
	dib.writeUInt32LE(40, 0); dib.writeInt32LE(size, 4); dib.writeInt32LE(size * 2, 8); dib.writeUInt16LE(1, 12); dib.writeUInt16LE(32, 14);
	for (let i = 0; i < size * size; i++) dib.set([color[2], color[1], color[0], 255], 40 + i * 4);
	head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[6] = head[7] = size; head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(dib.length, 14); head.writeUInt32LE(22, 18);
	return Buffer.concat([head, dib]);
}

const made = new Set();
export function newId() {
	const id = `pitest${randomBytes(6).toString("hex")}`;
	made.add(id);
	return id;
}
export const app = (more = {}) => ({ v: 1, id: newId(), name: "PiTest Budget", url: "http://127.0.0.1:9/at/w/x/t/y", ...more });

let count = 0;
export function packed(description, ico = icon()) {
	const folder = join(work, `package ü ${++count}`);
	mkdirSync(folder);
	if (description !== undefined) writeFileSync(join(folder, "app.json"), typeof description === "string" || Buffer.isBuffer(description) ? description : JSON.stringify(description));
	if (ico) writeFileSync(join(folder, "icon.ico"), ico);
	return folder;
}

// Runs a command of the launcher to its end; its one line of JSON and its exit code.
export function command(exe, ...args) {
	return new Promise((done, fail) => {
		const child = spawn(exe, args, { stdio: ["ignore", "pipe", "pipe"] });
		const out = [];
		child.stdout.on("data", (d) => out.push(d));
		child.on("error", fail);
		child.on("close", (code) => {
			const bytes = Buffer.concat(out);
			try {
				const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
				assert.equal(text.trimEnd().split("\n").length, 1, `one line: ${text}`);
				done({ code, pid: child.pid, ...JSON.parse(text) });
			} catch (error) {
				fail(new Error(`${args.join(" ")} said ${JSON.stringify(bytes.toString())}: ${error.message}`));
			}
		});
	});
}
export async function installed(description, { exe = shipped, ico, open } = {}) {
	const answer = await command(exe, "--install", packed(description, ico), ...(open ? ["--open"] : []));
	assert.deepEqual([answer.code, answer.ok, answer.error], [0, true, undefined]);
	return answer;
}
export const uninstall = (id, exe = shipped, ...more) => command(exe, "--uninstall", id, ...more);

// Windows' own list of installed apps, as Settings and winget read it: the values of the app's key, or nothing.
export const listKey = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
export function entryOf(id) {
	const got = spawnSync("powershell", ["-NoProfile", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty -LiteralPath 'Registry::${listKey}\\PiApps.${id}' -ErrorAction Stop | Select-Object * -ExcludeProperty PS* | ConvertTo-Json -Compress`], { encoding: "utf8" });
	return got.status === 0 ? JSON.parse(got.stdout) : null;
}

// A dialog of Windows' newer kind: its words and buttons are there for UI Automation only.
export const dialogOf = (pid, title = "") => ask("windows", pid, "#32770").find((w) => w.title.includes(title));
// The system's Save dialog of an app: `answer` writes a path and presses Save; without one only the suggested name comes back.
export const saveDialog = (id) => until("the Save dialog", () => dialogOf(windowsOf(id)[0].pid, "Save As"));
export function answerSave(box, path) {
	// Not waited for: pressing Save returns only once the question whether to replace is answered.
	return new Promise((done, fail) => { const p = spawn(join(obj, "probe.exe"), ["saveas", box.hwnd, ...(path ? [path] : [])], { stdio: ["ignore", "pipe", process.env.PI_TEST_REAL_INPUT ? "inherit" : "ignore"] }); let out = ""; p.stdout.on("data", (d) => { out += d; }); p.stdout.on("data", () => { try { const said = JSON.parse(out); if (said.error) fail(new Error(`the Save dialog: ${said.error}`)); else done(said.suggested); } catch {} }); p.on("close", (code) => fail(new Error(`the Save dialog was not answered: ${code} ${out}`))); });
}
// What one app uses in memory, all its processes: the private working set, as the Task Manager counts.
export function memoryOf(id) {
	const pids = processes().filter((p) => p.command.includes(id)).map((p) => p.pid);
	const text = execFileSync("powershell", ["-NoProfile", "-Command", `(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { @(${pids.join(",")}) -contains $_.IDProcess } | Measure-Object WorkingSetPrivate -Sum).Sum`], { encoding: "utf8" });
	return Math.round(Number(text) / 1048576);
}
export const textIn = (window) => ask("find", window.hwnd, "").map((e) => e.name).filter(Boolean).join("\n");

export const windowsOf = (id) => ask("windows", 0, `badlogic.PiApps.${id}`);
export const boxesOf = (pid) => ask("windows", pid, "#32770");
export const wordsOf = (window) => window.children.filter((c) => c.class === "Static").map((c) => c.text).join("\n").trim();
export const buttonOf = (window, text) => window.children.find((c) => c.class === "Button" && c.text.replace("&", "") === text);
// Presses a button of a window through UI Automation: a click message does nothing in a window that is not in front.
export const pressIn = (window, text) => assert.equal(ask("invoke", window.hwnd, text)[0]?.hr, 0, `press ${text}`);
export const noticeOf = (window) => (window?.children.some((c) => c.class === "PiAppsNotice" && c.visible) ? wordsOf(window) : null);

// Opens an installed app without taking the keyboard from whoever is at this PC. `debug`: its page can be driven (see Page).
export async function opened(id, { debug = false, args = "", env = {}, show = 4 } = {}) {
	const record = JSON.parse(readFileSync(join(appFolder(id), "install.json"), "utf8"));
	const exe = debug && ownArguments ? logging : join(root, "launcher", record.launcher, "pi-app.exe"), port = join(appFolder(id), "web", "EBWebView", "DevToolsActivePort");
	rmSync(port, { force: true });
	const flags = `${debug ? "--remote-debugging-port=0 " : ""}${args}`.trim();
	const { pid } = JSON.parse(execFileSync(join(obj, "probe.exe"), ["launch", String(show), exe, "--app", id], { encoding: "utf8", env: { ...process.env, ...(flags ? { [ownArguments && debug ? "PI_TEST_BROWSER_ARGUMENTS" : "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"]: flags } : {}), ...env } }));
	const window = await until("the window", () => windowsOf(id)[0]);
	return { pid, window, now: () => windowsOf(id)[0], page: debug ? await Page.of(port) : null };
}
export async function closed(id) {
	for (const w of windowsOf(id)) probe("post", w.hwnd, 0x10, 0);
	await until("the window closed", () => !windowsOf(id).length);
	await until("the browser ended", () => !processes().some((p) => p.command.includes(id)));
}
export const alive = (pid) => {
	try { process.kill(pid, 0); return true; } catch { return false; }
};
export function processes() {
	const text = execFileSync("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter \"Name like 'pi-app%' or Name='msedgewebview2.exe' or Name like 'pia%'\" | ForEach-Object { @{ pid = $_.ProcessId; parent = $_.ParentProcessId; name = $_.Name; command = [string]$_.CommandLine } })"], { encoding: "utf8", maxBuffer: 1 << 26 });
	return text.trim() ? JSON.parse(text) : [];
}

// The page inside an app, through the browser's debugging port. Clicks made here count as a person's for the page.
export class Page {
	static async of(portFile) {
		const port = await until("the debugging port", () => { try { return readFileSync(portFile, "utf8").split("\n")[0]; } catch { return ""; } });
		const target = await until("the page", async () => { try { return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch { return null; } });
		const page = new Page();
		page.socket = new WebSocket(target.webSocketDebuggerUrl);
		page.waiting = new Map();
		page.events = [];
		page.next = 0;
		await new Promise((done, fail) => { page.socket.onopen = done; page.socket.onerror = fail; });
		page.socket.onmessage = ({ data }) => {
			const m = JSON.parse(data);
			if (m.id) { page.waiting.get(m.id)?.(m); page.waiting.delete(m.id); } else page.events.push(m);
		};
		page.socket.onclose = () => { for (const f of page.waiting.values()) f({ error: { message: "closed" } }); };
		return page;
	}
	send(method, params = {}) {
		return new Promise((done, fail) => {
			const id = ++this.next;
			this.waiting.set(id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
			this.socket.send(JSON.stringify({ id, method, params }));
		});
	}
	async run(expression, person = false) {
		const { result, exceptionDetails } = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: person });
		if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result.value;
	}
	is(path) {
		this.settled = false;
		return until(`the page ${path}`, async () => { try { return (await this.run("document.readyState === 'complete' && location.pathname + location.search")) === path; } catch { return false; } });
	}
	async click(selector) {
		if (!this.settled) await sleep(700); // a page just loaded takes no input before it was painted
		this.settled = true;
		const { x, y } = await this.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
		for (const type of ["mousePressed", "mouseReleased"]) await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
	}
}

// A server of the test's own. `routes` answers by path; every request is kept.
export async function serve(routes = {}, port = 0, make = createServer) {
	const requests = [];
	const server = make((req, res) => {
		const path = new URL(req.url, "http://x").pathname;
		requests.push({ method: req.method, url: req.url, path, agent: req.headers["user-agent"] ?? "" });
		if (path === "/favicon.ico") return res.writeHead(404).end();
		const answer = routes[path] ?? routes["*"];
		if (!answer) return res.writeHead(404, { "content-type": "text/html" }).end("<title>none</title>none");
		if (typeof answer === "function") return answer(req, res);
		res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><meta charset=utf-8>${answer}`);
	});
	await new Promise((done, fail) => server.on("error", fail).listen(port, "127.0.0.1", done));
	const base = `http://127.0.0.1:${server.address().port}`;
	return { base, port: server.address().port, requests, hits: (path) => requests.filter((r) => r.path === path).length, stop: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}

export async function cleanUp() {
	// A failed test may have left a dialog open.
	if (made.size) for (const p of processes()) if (/^(pi-app|pia)/i.test(p.name) && / "?--remove"? /.test(p.command) && [...made].some((id) => p.command.includes(id))) process.kill(p.pid);
	for (const id of made) {
		const answer = await uninstall(id, shipped, "--known").catch((error) => ({ ok: false, error: error.message }));
		if (!answer.ok) console.error(`left behind: ${id}: ${answer.error}`);
	}
	made.clear();
}
// Nothing of a test may stay on this PC.
export function leftovers() {
	const out = [];
	for (const folder of [folders.desktop, startMenu]) if (existsSync(folder)) for (const name of readdirSync(folder)) if (name.startsWith("PiTest")) out.push(join(folder, name));
	if (existsSync(join(root, "apps"))) for (const name of readdirSync(join(root, "apps"))) if (/^\.?pitest/.test(name)) out.push(join(root, "apps", name));
	out.push(...(spawnSync("reg", ["query", listKey], { encoding: "utf8" }).stdout.match(/PiApps\.pitest\w*/g) ?? []));
	return out;
}
process.on("exit", () => {
	try { rmSync(work, { recursive: true, force: true, maxRetries: 5 }); } catch {} // a program of a failed test may still hold it
});

export function everyFile(folder) {
	return readdirSync(folder, { recursive: true }).map((n) => join(folder, n)).filter((f) => { try { return statSync(f).isFile(); } catch { return false; } });
}
// The files under a folder whose bytes hold the text, as UTF-8 or UTF-16.
export function holding(folder, text) {
	const forms = [Buffer.from(text), Buffer.from(text, "utf16le")];
	return everyFile(folder).filter((f) => { try { const bytes = readFileSync(f); return forms.some((t) => bytes.includes(t)); } catch { return false; } }).map((f) => f.slice(folder.length));
}
export const download = (exe, description, ico = icon()) => {
	const json = Buffer.from(typeof description === "string" ? description : JSON.stringify(description)), tail = Buffer.alloc(16);
	tail.writeUInt32LE(json.length, 0); tail.writeUInt32LE(ico.length, 4); tail.write("PIAPP001", 8, "latin1");
	return Buffer.concat([readFileSync(exe), json, ico, tail]);
};
