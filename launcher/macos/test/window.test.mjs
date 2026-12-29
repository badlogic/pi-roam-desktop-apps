// The app on the screen: needs a Mac somebody is logged in at, with leave to click and to press keys (Accessibility)
// for whoever runs it. It takes the screen for some minutes, and removes what it installed.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, afterEach, before, test as nodeTest } from "node:test";
import { bundleId, dataOf, folder, frame, install, key, launcher, macos, never, newId, pids, quit, screenshot, sh, temp, tool, ui, uninstall, until } from "./lib.mjs";
import { startPi } from "./pi.mjs";
import { downloadScript, icon, infoPlist } from "./plugin.mjs";

const test = (name, body) =>
	nodeTest(name, { timeout: 180000 }, async (t) => {
		try {
			await body(t);
		} catch (error) {
			screenshot("failed");
			throw error;
		}
	});
const pi = await startPi();
const other = await startPi({ host: "127.0.0.1" });
const made = [];
const sha = (text) => createHash("sha256").update(text).digest("hex");
const APP = (r) => !/Safari\/|Chrome\//.test(r.agent);

/** Installs an app and opens it; `up`: waits for its page. */
async function start({ id = newId(), name = "Budget", url = pi.url, open = true, up = true, ...rest } = {}) {
	made.push(id);
	const done = await install(folder({ id, name, url, ...rest }), { open });
	assert.equal(done.code, 0, done.stdout + done.stderr);
	if (open && up) await until("the page", () => pi.isUp());
	return { id, path: done.json.app, start: join(dataOf(id), "start"), used: join(dataOf(id), "used") };
}
const open = (app) => sh("open", app.path);
const close = async (app) => {
	await uninstall(app.id);
	await until("the page went", () => !pi.isUp());
};
const sheet = (id) => ui(id, "get value of static texts of sheet 1 of window 1");
const press = (id, button) => ui(id, `click button "${button}" of sheet 1 of window 1`);
const noSheet = (id) => until("no sheet", () => ui(id, "count sheets of window 1") === "0");
const notice = (id) => ui(id, "get value of static texts of window 1");

/** Clicks an element of the page with the mouse, as a person does. */
async function click(id, selector, how = "click") {
	ui(id, "set frontmost to true");
	const [x, y, height, width] = await pi.page(`const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "center" });
		const r = e.getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 40), r.y + r.height / 2, innerHeight, innerWidth]`);
	const f = await until("a window", () => frame(id));
	const zoom = f.width / width;
	tool(how, f.x + x * zoom, f.y + f.height - (height - y) * zoom);
}
/** Puts HTML into the page. */
const put = (html) => pi.page(`document.querySelector("#stage").innerHTML = ${JSON.stringify(html)}`);

let catcher;
let mailBefore;
before(() => {
	tool("screen");
	const app = join(macos, "build/Catcher.app");
	mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
	sh("cp", join(macos, "build/tool"), join(app, "Contents/MacOS/tool"));
	writeFileSync(
		join(app, "Contents/Info.plist"),
		infoPlist("catcher", "Catcher").replace("pi-app<", "tool<").replace("<key>CFBundleName<", `<key>LSUIElement</key><true/><key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>test</string><key>CFBundleURLSchemes</key><array><string>mailto</string><string>pitest</string></array></dict></array><key>CFBundleName<`),
	);
	sh("codesign", "--force", "--sign", "-", app);
	sh("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", "-f", app);
	catcher = join(tmpdir(), "catcher.log");
	rmSync(catcher, { force: true });
	mailBefore = tool("default", "mailto");
	console.log("mailto was", mailBefore, "now", tool("default", app, "mailto"), "https", tool("default", "https"));
});
// A test that failed leaves nothing for the next one.
afterEach(async () => {
	for (const id of made.splice(0)) if (existsSync(dataOf(id)) || pids(id).length) await uninstall(id);
	Object.assign(pi, { status: 0, startPage: undefined, replaces: true, open: true });
	await until("the page went", () => !pi.isUp());
});
after(async () => {
	if (mailBefore && mailBefore !== "none") tool("default", mailBefore, "mailto");
	sh("pkill", "-f", "Catcher.app");
	await pi.stop();
	await other.stop();
});

/** What is left of an app in the person's Library and the system's temporary folders. */
const leftovers = (id) =>
	sh("sh", "-c", `find ~/Library "$(getconf DARWIN_USER_CACHE_DIR)" "$(getconf DARWIN_USER_TEMP_DIR)" -name '*${id}*' 2>/dev/null; true`)
		.out.split("\n").filter((line) => line && !/pi-app-test-/.test(line));

// ---- starting

test("the first start signs in, and the start address is gone once the app's address was reached", async () => {
	pi.open = false;
	const secret = "firstsecret123456";
	const app = await start({ name: "Budget – Überblick", start: pi.start(secret), open: false });
	assert.ok(existsSync(app.start));
	const from = pi.requests.length;
	open(app);
	await until("the page", () => pi.isUp());
	await until("the start address went", () => !existsSync(app.start));
	assert.equal(readFileSync(app.used, "utf8"), sha(`${pi.origin}/_pi-roam/sign-in/desktop-app/#app.${secret}`));
	assert.deepEqual(pi.requests.slice(from).filter((r) => !/favicon|touch-icon/.test(r.path)).map((r) => r.path), ["/_pi-roam/sign-in/desktop-app/", "/redeem", "/at/app"]);
	assert.equal(await pi.page("return location.pathname"), "/view/somewhere-else", "the page replaced its address");
	assert.equal(ui(app.id, "get name of window 1"), "Budget – Überblick", "the window has the app's name, not the page's title");
	screenshot("first-start");
	// Nowhere on this Mac, WebKit's own files included.
	await quit(app.id);
	const found = sh("sh", "-c", `grep -rl ${secret} ~/Library/WebKit ~/Library/Caches ~/Library/HTTPStorages ~/Library/Preferences ~/Library/"Application Support/Pi Apps" ~/Applications "$(getconf DARWIN_USER_CACHE_DIR)" 2>/dev/null; true`).out;
	assert.equal(found.trim(), "", "files with the secret");
	await close(app);
});

test("signed in and remembered after a restart, also when it was killed right after the sign-in", async () => {
	pi.open = false;
	for (const end of ["quit", "TERM", "KILL"]) {
		const app = await start({ start: pi.start(`restart${end}`) });
		await pi.page(`localStorage.setItem("kept", "${end}"); addEventListener("pagehide", () => localStorage.setItem("hidden", "yes"))`);
		if (end === "quit") await quit(app.id);
		else process.kill(pids(app.id)[0], `SIG${end}`);
		await until("ended", () => pids(app.id).length === 0 && !pi.isUp());
		const from = pi.requests.length;
		open(app);
		try {
			await until("the page, signed in", () => pi.isUp(), 8000);
			const kept = await pi.page('return localStorage.getItem("kept") + "," + localStorage.getItem("hidden")');
			console.log(`after ${end}: cookie kept, localStorage ${kept}`);
			if (end !== "KILL") assert.equal(kept, `${end},yes`, "also what the page saved as it went");
		} catch (error) {
			console.log(`after ${end}:`, pi.requests.slice(from));
			throw error;
		}
		assert.equal(pi.count("/_pi-roam/sign-in/desktop-app/", from), 0);
		await uninstall(app.id);
		await until("the page went", () => !pi.isUp());
	}
});

test("two apps do not share a sign-in", async () => {
	pi.open = false;
	const a = await start({ name: "One", start: pi.start("shareone") });
	await quit(a.id);
	await until("gone", () => !pi.isUp());
	const from = pi.requests.length;
	const b = await start({ name: "Two", up: false });
	const seen = await until("its request", () => pi.requests.slice(from).find((r) => r.path === "/at/app"));
	assert.equal(seen.cookie, "");
	await uninstall(b.id);
	await uninstall(a.id);
});

test("a start address that did not work is kept, and opened again", async () => {
	const address = `${pi.origin}/_pi-roam/sign-in/desktop-app/#app.unknownsecret`;
	const app = await start({ start: address, up: false });
	await until("the start page", () => pi.requests.some((r) => r.path === "/redeem"));
	await never("the start address went", () => !existsSync(app.start));
	await quit(app.id);
	const from = pi.requests.length;
	// It works now.
	pi.start("unknownsecret");
	open(app);
	await until("the page", () => pi.isUp());
	assert.equal(pi.count("/_pi-roam/sign-in/desktop-app/", from), 1);
	await until("the start address went", () => !existsSync(app.start));
	// The same one once more, as a download opened a second time brings it: straight to the app.
	await quit(app.id);
	await until("gone", () => !pi.isUp());
	const again = pi.requests.length;
	writeFileSync(app.start, `${address}\n`);
	open(app);
	await until("the page", () => pi.isUp());
	assert.equal(pi.count("/_pi-roam/sign-in/desktop-app/", again), 0);
	assert.ok(!existsSync(app.start));
	await close(app);
});

test("a page that only shows the app's address in its bar did not reach it", async () => {
	pi.startPage = () => `<script>history.replaceState(null, "", "/at/app")</script>pretends`;
	const app = await start({ start: pi.start("pretender"), up: false });
	await until("the start page", () => ui(app.id, "count windows") === "1");
	await never("the start address went", () => !existsSync(app.start), 2500);
	pi.startPage = undefined;
	await close(app);
});

test("a start address answered with a redirect of the server", async () => {
	pi.pages["/_pi-roam/sign-in/redirect"] = (send) => {
		pi.signedIn.add("redirected");
		send(302, "text/plain", "", { location: pi.url, "set-cookie": "session=redirected; Path=/; Max-Age=1000" });
	};
	const app = await start({ start: `${pi.origin}/_pi-roam/sign-in/redirect` });
	await until("the start address went", () => !existsSync(app.start));
	await close(app);
});

test("not reachable at the first start: says so, tries by itself, and signs in then", async () => {
	const down = await startPi();
	const app = await start({ url: down.url, start: down.start("later"), open: false });
	await down.stop();
	open(app);
	await until("the notice", () => /can't be reached/.test(notice(app.id)));
	screenshot("unreachable");
	assert.doesNotMatch(notice(app.id), /later|sign-in|127\.0\.0\.1/, "no address in the notice");
	assert.ok(existsSync(app.start));
	await down.back();
	await until("the page by itself", () => down.isUp(), 12000);
	await until("the start address went", () => !existsSync(app.start));
	assert.doesNotMatch(notice(app.id), /can't be reached/);
	await uninstall(app.id);
	await down.stop();
});

test("a second start brings the window forward, and there is one process", async () => {
	const app = await start();
	const [pid] = pids(app.id);
	const from = pi.requests.length;
	open(app);
	sh("open", "-n", app.path);
	for (const n of [1, 2]) await new Promise((resolve) => execFile(join(app.path, "Contents/MacOS/pi-app"), { timeout: 10000 }, (error) => resolve(assert.ok(!error, `start ${n}: ${error}`))));
	await never("a second process", () => pids(app.id).length > 1 || pids(app.id)[0] !== pid);
	assert.equal(pi.count("/at/app", from), 0, "it was not loaded again");
	// Out of the Dock and from behind another app.
	ui(app.id, 'set value of attribute "AXMinimized" of window 1 to true');
	await until("minimized", () => !frame(app.id));
	open(app);
	await until("back", () => frame(app.id));
	ui(app.id, 'set value of attribute "AXMinimized" of window 1 to true');
	await until("minimized", () => !frame(app.id));
	execFile(join(app.path, "Contents/MacOS/pi-app"));
	await until("back", () => frame(app.id));
	sh("open", "-a", "Finder");
	await until("Finder in front", () => tool("front") === "com.apple.finder");
	open(app);
	await until("in front", () => tool("front") === bundleId(app.id));
	await close(app);
	// Ten starts at once.
	const many = await start({ open: false });
	const runs = Array.from({ length: 10 }, () => spawn(join(many.path, "Contents/MacOS/pi-app"), { stdio: "ignore" }));
	await until("one left", () => runs.filter((run) => run.exitCode === null).length === 1);
	await until("the page", () => pi.isUp());
	await close(many);
});

test("an app.json that breaks a rule opens nothing and says why", async () => {
	const app = await start({ open: false });
	const from = pi.requests.length;
	writeFileSync(join(app.path, "Contents/Resources/app.json"), JSON.stringify({ v: 1, id: app.id, name: "Budget", url: "http://pi.example/" }));
	open(app);
	const text = await until("the alert", () => ui(app.id, "get value of static texts of window 1"));
	assert.match(text, /can't be opened.*neither https/);
	screenshot("refused");
	ui(app.id, "click button 1 of window 1");
	await until("ended", () => pids(app.id).length === 0);
	assert.equal(pi.requests.length, from);
	await uninstall(app.id);
	// A start address of another site.
	const second = await start({ open: false });
	mkdirSync(dataOf(second.id), { recursive: true });
	writeFileSync(second.start, `${other.origin}/#SECRET`);
	open(second);
	assert.match(await until("the alert", () => ui(second.id, "get value of static texts of window 1")), /another origin/);
	assert.equal(other.requests.length, 0);
	await uninstall(second.id);
});

// ---- links

test("links to other places open once, in the browser, and only on a click", async () => {
	const app = await start();
	const from = pi.requests.length;
	const outside = (path) => other.requests.filter((r) => r.path === path);
	const once = async (path, server = other) => {
		const seen = await until(path, () => server.requests.find((r) => r.path === path), 40000);
		await never(`${path} twice`, () => server.requests.filter((r) => r.path === path).length > 1, 1200);
		assert.ok(!APP(seen), `asked by ${seen.agent}`);
		return seen;
	};
	await put(`<a id=a href="${other.origin}/link">Link</a>
		<a id=b href="${other.origin}/blank" target=_blank>New window</a>
		<button id=c onclick="window.open('${other.origin}/opened')">window.open</button>
		<button id=d onclick="location.href='${other.origin}/scripted'">location</button>
		<a id=e href="/own" target=_blank>Own page, new window</a>
		<a id=f href="/redirects-out">Redirect</a>
		<a id=g href="mailto:mario@example.com?subject=hi">Mail</a>
		<a id=h href="pitest://run?x=1">Another scheme</a>
		<a id=i href="${other.origin}/with-download" download>Download from elsewhere</a>
		<iframe id=frame src="${other.origin}/framed" width=300 height=60></iframe>`);
	pi.pages["/redirects-out"] = (send) => send(302, "text/plain", "", { location: `${other.origin}/redirected` });
	await until("the frame", () => outside("/framed").length);
	assert.ok(APP(outside("/framed")[0]), "a frame is the page's business");

	// Without a click.
	await pi.page(`document.querySelector("#a").click(); document.querySelector("#b").click(); document.querySelector("#c").click(); document.querySelector("#d").click(); document.querySelector("#g").click();`);
	await never("a link opened without a click", () => ["/link", "/blank", "/opened", "/scripted"].some((path) => outside(path).length) || existsSync(catcher), 3000);

	for (const [selector, path] of [["#a", "/link"], ["#b", "/blank"], ["#c", "/opened"], ["#d", "/scripted"], ["#f", "/redirected"], ["#i", "/with-download"]]) {
		await click(app.id, selector);
		await once(path);
	}
	await click(app.id, "#e");
	await once("/own", pi);
	screenshot("links");
	await click(app.id, "#g");
	await until("mail", () => existsSync(catcher), 20000);
	assert.equal(readFileSync(catcher, "utf8"), "mailto:mario@example.com?subject=hi\n");
	await click(app.id, "#h");
	await never("pitest opened", () => /pitest/.test(readFileSync(catcher, "utf8")), 2500);
	// One click, many windows: one.
	await put(`<button id=many onclick="for (let i = 0; i < 5; i++) { const a = document.createElement('a'); a.href = '${other.origin}/many' + i; a.target = '_blank'; document.body.append(a); a.click(); }">Many</button>`);
	await click(app.id, "#many");
	await until("one of many", () => other.requests.some((r) => r.path.startsWith("/many")));
	await never("more than one", () => other.requests.filter((r) => r.path.startsWith("/many")).length > 1);
	assert.equal(await pi.page("return location.origin"), pi.origin, "the app is where it was");
	assert.equal(pi.count("/at/app", from), 0, "and was never loaded again");
	sh("osascript", "-e", 'tell application "Safari" to quit');
	await close(app);
});

test("a Pi that sends the first page elsewhere: said, not requested", async () => {
	pi.pages["/moved"] = (send) => send(302, "text/plain", "", { location: `${other.origin}/moved-here` });
	const app = await start({ url: `${pi.origin}/moved`, up: false });
	await until("the notice", () => /has moved.*127\.0\.0\.1/.test(notice(app.id)));
	await never("requested", () => other.requests.some((r) => r.path === "/moved-here"));
	await uninstall(app.id);
});

// ---- dialogs, files

test("alert, confirm, prompt, and whose they are", async () => {
	const app = await start();
	const ask = (code) => pi.page(`setTimeout(() => { window.answer = undefined; window.answer = [${code}]; }, 0)`);
	const answer = () => until("an answer", async () => (await pi.page("return JSON.stringify(window.answer ?? null)")) !== "null" && pi.page("return window.answer"));
	const appears = (text) => until(text, () => sheet(app.id).includes(text) && sheet(app.id));

	await ask("alert('Hello „World“ 👋')");
	assert.match(await appears("Hello"), /^Hello „World“ 👋,?$/);
	screenshot("alert");
	press(app.id, "OK");
	await answer();
	await ask("confirm('Really?')");
	await appears("Really?");
	press(app.id, "Cancel");
	assert.deepEqual(await answer(), [false]);
	await ask("confirm('Really now?')");
	await appears("Really now?");
	press(app.id, "OK");
	assert.deepEqual(await answer(), [true]);
	await ask("prompt('Your name?', 'nobody')");
	await appears("Your name?");
	screenshot("prompt");
	key(app.id, "a", "command");
	key(app.id, "somebody");
	key(app.id, 36);
	assert.deepEqual(await answer(), ["somebody"]);
	await ask("prompt('Again?', 'kept')");
	await appears("Again?");
	press(app.id, "OK");
	assert.deepEqual(await answer(), ["kept"]);
	await ask("prompt('Once more?', 'x')");
	await appears("Once more?");
	key(app.id, 53); // Escape
	assert.deepEqual(await answer(), [null]);

	// A frame of another site, and one of no site.
	other.pages["/asks"] = (send) => send(200, "text/html", "<script>setTimeout(() => alert('Your password?'), 200)</script>");
	await put(`<iframe src="${other.origin}/asks"></iframe>`);
	assert.match(await appears("Your password?"), new RegExp(`An embedded page at ${other.origin} says:, Your password`));
	press(app.id, "OK");
	await noSheet(app.id);
	await put(`<iframe sandbox="allow-scripts allow-modals" srcdoc="<script>alert('nobody')</script>"></iframe>`);
	assert.match(await appears("nobody"), /An embedded page says:/);
	press(app.id, "OK");
	await noSheet(app.id);

	// Its buttons are in reach however long it is, and it does not keep the app from quitting.
	await ask("alert('long '.repeat(100000))");
	await appears("long");
	const window = frame(app.id);
	const [x, y] = ui(app.id, 'get position of button "OK" of sheet 1 of window 1').split(", ").map(Number);
	assert.ok(y < Number(tool("screen").split(" ")[1]) && x >= window.x, `OK at ${x}, ${y}`);
	await quit(app.id);
	await uninstall(app.id);
});

test("the file picker", async () => {
	const app = await start();
	await put(`<input id=one type=file onchange="this.files[0].text().then((t) => window.picked = this.files[0].name + ':' + t)" oncancel="window.picked = 'cancelled'">`);
	const file = join(temp(), "Prüfung 1.txt");
	writeFileSync(file, "what is in it");
	await click(app.id, "#one");
	await until("the picker", () => ui(app.id, "count sheets of window 1") !== "0");
	key(app.id, "g", "command", "shift");
	await until("the path field", () => ui(app.id, "count sheets of sheet 1 of window 1") !== "0");
	sh("sh", "-c", `printf %s '${file}' | LC_ALL=en_US.UTF-8 pbcopy`);
	key(app.id, "a", "command");
	key(app.id, "v", "command");
	await until("the path", () => JSON.stringify(ui(app.id, "get value of text fields of sheet 1 of sheet 1 of window 1")).includes("fung"));
	key(app.id, 36);
	await until("the path taken", () => ui(app.id, "count sheets of sheet 1 of window 1") === "0");
	screenshot("file-picker");
	key(app.id, 36);
	assert.match((await until("the file", () => pi.page("return window.picked"))).normalize(), /^Prüfung 1\.txt:what is in it$/);
	await pi.page("window.picked = undefined");
	await click(app.id, "#one");
	await until("the picker", () => ui(app.id, "count sheets of window 1") !== "0");
	// The first Escape can come while the picker still moves in.
	await until("the picker gone", () => ui(app.id, "count sheets of window 1") === "0" || (key(app.id, 53), false));
	assert.equal(await until("the answer", () => pi.page("return window.picked")), "cancelled");
	await close(app);
});

test("downloads go to the Downloads folder", async () => {
	const app = await start();
	const name = `pi-app-test-${app.id}`;
	const down = (file) => join(homedir(), "Downloads", file);
	const has = async (file, text) => {
		await until(file, () => existsSync(down(file)) && readFileSync(down(file), "utf8") === text);
	};
	pi.pages["/file"] = (send) => send(200, "text/plain", "one", { "content-disposition": `attachment; filename="${name}.txt"` });
	pi.pages["/zip"] = (send) => send(200, "application/zip", "zip");
	pi.pages["/missing"] = (send) => send(404, "text/plain", "not here");
	pi.pages["/cut"] = (send, response) => {
		response.writeHead(200, { "content-type": "application/octet-stream", "content-length": "1000000", "content-disposition": `attachment; filename="${name}-cut.bin"` });
		response.write("x".repeat(5000));
		setTimeout(() => response.destroy(), 700);
	};
	pi.pages["/slow"] = (send, response) => {
		response.writeHead(200, { "content-type": "application/octet-stream", "content-length": "1000000", "content-disposition": `attachment; filename="${name}-slow.bin"` });
		response.write("x".repeat(5000));
	};
	await put(`<a id=a href="/file">Attachment</a><a id=b href="/plain" download="${name}-ünïcode.html">With download</a>
		<a id=c href="/zip" download="${name}.tar.gz">Zip</a><button id=d onclick="const a = document.createElement('a'); a.href = window.URL.createObjectURL(new Blob(['from a blob'])); a.download = '${name}.blob.csv'; a.click()">Blob</button>
		<a id=e href="data:text/plain,data" download="${name}-data.txt">Data</a><a id=f href="/missing" download="${name}-missing.txt">Missing</a>
		<a id=g href="/cut">Cut off</a><a id=h href="/slow">Slow</a>
		<iframe sandbox="allow-scripts allow-downloads" id=w srcdoc="<script>onmessage = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['widget'])); a.download = '${name}-widget.txt'; a.click(); }</script>"></iframe>`);
	await click(app.id, "#a");
	await has(`${name}.txt`, "one");
	console.log("a download's attributes:", sh("xattr", "-l", down(`${name}.txt`)).out.trim());
	assert.match(sh("xattr", down(`${name}.txt`)).out, /com\.apple\.quarantine/, "marked as downloaded");
	await click(app.id, "#a");
	await has(`${name} 2.txt`, "one");
	await click(app.id, "#b");
	await until("a name beyond ASCII", () => readdirSync(join(homedir(), "Downloads")).some((file) => file.normalize() === `${name}-ünïcode.html`));
	await click(app.id, "#c");
	await has(`${name}.tar.gz`, "zip");
	await click(app.id, "#d");
	await has(`${name}.blob.csv`, "from a blob");
	await click(app.id, "#e");
	await has(`${name}-data.txt`, "data");
	await pi.page(`document.querySelector("#w").contentWindow.postMessage("go", "*")`);
	await has(`${name}-widget.txt`, "widget");
	await click(app.id, "#f");
	assert.match(await until("what failed", () => sheet(app.id)), /-missing\.txt.*could not be downloaded.*404/);
	screenshot("download-failed");
	press(app.id, "OK");
	await noSheet(app.id);
	await click(app.id, "#g");
	assert.match(await until("what failed", () => sheet(app.id)), /-cut\.bin.*could not be downloaded/);
	press(app.id, "OK");
	await noSheet(app.id);
	assert.ok(!existsSync(down(`${name}-cut.bin`)), "no half file");
	assert.ok(!existsSync(down(`${name}-missing.txt`)));
	assert.equal(await pi.page("return location.pathname"), "/view/somewhere-else", "the page stayed");
	// Quitting asks while one runs; staying keeps it.
	await click(app.id, "#h");
	await until("it runs", () => existsSync(down(`${name}-slow.bin`)));
	key(app.id, "w", "command");
	await until("the question", () => /still running/.test(ui(app.id, "get value of static texts of windows as string")));
	screenshot("quit-while-downloading");
	key(app.id, 53);
	await never("it quit", () => pids(app.id).length === 0);
	assert.ok(existsSync(down(`${name}-slow.bin`)));
	await close(app);
	assert.ok(!existsSync(down(`${name}-slow.bin`)), "no half file after an uninstall");
	sh("sh", "-c", `rm -f ~/Downloads/pi-app-test-*`);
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
			await never("nothing", () => false, 1200);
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
	const file = join(homedir(), "Downloads", name);
	await until("the file", () => existsSync(file) && readFileSync(file, "utf8") === "linked");
	rmSync(file);
	await close(app);
});

// ---- when there is no page

test("the Pi goes and comes back; 502, 503 and 504 count as gone", async () => {
	const app = await start();
	for (const status of [502, 503, 504]) {
		pi.status = status;
		key(app.id, "r", "command");
		await until("the notice", () => new RegExp(`can't be reached.*${status}`).test(notice(app.id)));
		if (status === 502) screenshot("bad-gateway");
		pi.status = 0;
		await until("the page by itself", () => pi.isUp() && !/reached/.test(notice(app.id)), 12000);
	}
	// Any other error is the Pi's own answer.
	pi.status = 500;
	key(app.id, "r", "command");
	await until("the page went", () => !pi.isUp());
	await never("the notice", () => /can't be reached/.test(notice(app.id)), 2000);
	screenshot("the-pis-own-error");
	pi.status = 0;
	key(app.id, "r", "command");
	await until("the page", () => pi.isUp());
	// Try again, without waiting for the next time.
	await pi.stop();
	key(app.id, "r", "command");
	await until("the notice", () => /can't be reached/.test(notice(app.id)));
	const from = pi.requests.length;
	await pi.back();
	const asked = Date.now();
	key(app.id, 36);
	await until("the page", () => pi.requests.length > from, 12000);
	console.log(`Try again asked after ${Date.now() - asked} ms`);
	await close(app);
});

test("a page whose process ended says so, and Try again brings it back", async () => {
	const app = await start();
	await pi.page(`setTimeout(() => alert("left open"), 0)`);
	await until("the dialog", () => sheet(app.id).includes("left open"));
	const content = sh("pgrep", "-f", "com.apple.WebKit.WebContent").out.trim().split("\n").at(-1);
	sh("kill", "-9", content);
	await until("the notice", () => /The page stopped/.test(notice(app.id)));
	assert.equal(ui(app.id, "count sheets of window 1"), "0", "its dialog went with it");
	screenshot("page-stopped");
	const from = pi.requests.length;
	await until("the page went", () => !pi.isUp());
	await never("it came back unasked", () => pi.requests.length > from, 7000);
	key(app.id, 36);
	await until("the page", () => pi.requests.length > from);
	await close(app);
});

// ---- the window, the keys

test("reload, zoom, the menu bar, copy and paste", async () => {
	pi.replaces = false;
	const app = await start({ name: "Menüs & Co" });
	const loads = () => pi.count("/at/app");
	for (const press of [() => key(app.id, "r", "command"), () => key(app.id, 96), () => ui(app.id, 'click menu item "Reload" of menu 1 of menu bar item "View" of menu bar 1')]) {
		const from = loads();
		press();
		await until("a reload", () => loads() === from + 1);
		await until("the page", () => pi.isUp());
	}
	const width = () => pi.page("return innerWidth");
	const usual = await width();
	key(app.id, "+", "command");
	await until("bigger", async () => (await width()) < usual);
	key(app.id, "=", "command");
	const big = await until("bigger still", async () => { const w = await width(); return w < usual / 1.15 && w; });
	screenshot("zoomed");
	await quit(app.id);
	await until("gone", () => !pi.isUp());
	open(app);
	await until("the page", () => pi.isUp());
	assert.equal(await width(), big, "the zoom is kept");
	key(app.id, "-", "command");
	await until("smaller", async () => (await width()) > big);
	key(app.id, "0", "command");
	await until("as before", async () => (await width()) === usual);

	const bar = ui(app.id, "get name of menu bar items of menu bar 1").split(", ").slice(1);
	assert.deepEqual(bar, ["Menüs & Co", "Edit", "View", "Window"]);
	for (const menu of bar) console.log(menu, "->", ui(app.id, `get name of menu items of menu 1 of menu bar item "${menu}" of menu bar 1`));
	assert.match(ui(app.id, 'get name of menu items of menu 1 of menu bar item "Menüs & Co" of menu bar 1'), /About Menüs & Co.*Remove This App….*Hide Menüs & Co.*Quit Menüs & Co/);

	await put(`<input id=in value="some text"><input id=out>`);
	await click(app.id, "#in");
	key(app.id, "a", "command");
	key(app.id, "x", "command");
	await until("cut", async () => (await pi.page('return document.querySelector("#in").value')) === "");
	await click(app.id, "#out");
	key(app.id, "v", "command");
	await until("pasted", async () => (await pi.page('return document.querySelector("#out").value')) === "some text");
	key(app.id, "z", "command");
	await until("undone", async () => (await pi.page('return document.querySelector("#out").value')) === "");
	pi.replaces = true;
	await close(app);
});

test("the window's place is kept, and corrected when it is off the screen", async () => {
	const app = await start();
	const first = frame(app.id);
	ui(app.id, "set position of window 1 to {60, 90}");
	ui(app.id, "set size of window 1 to {640, 480}");
	await until("moved", () => frame(app.id).width === 640);
	const moved = frame(app.id);
	assert.notDeepEqual(moved, first);
	for (const end of ["quit", "TERM"]) {
		if (end === "quit") await quit(app.id);
		else process.kill(pids(app.id)[0], "SIGTERM");
		await until("gone", () => pids(app.id).length === 0 && !pi.isUp());
		open(app);
		await until("the page", () => pi.isUp());
		assert.deepEqual(frame(app.id), moved, `after ${end}`);
	}
	const [width, height] = tool("screen").split(" ").map(Number);
	for (const [x, y, w, h] of [[9000, 9000, 640, 480], [-5000, 100, 640, 480], [100, -3000, 640, 480], [20000, 0, 9000, 9000]]) {
		await quit(app.id);
		await until("gone", () => !pi.isUp());
		sh("defaults", "write", bundleId(app.id), "NSWindow Frame window", `${x} ${y} ${w} ${h} 0 0 ${width} ${height} `);
		open(app);
		await until("the page", () => pi.isUp());
		const now = frame(app.id);
		assert.ok(now.x >= 0 && now.y >= 0 && now.x + now.width <= width && now.y + now.height <= height, `${[x, y, w, h]} became ${JSON.stringify(now)}`);
	}
	await close(app);
});

test("localhost and [::1] over http, and a page served there may ask for the microphone", async () => {
	for (const host of ["localhost", "::1"]) {
		const local = await startPi({ host });
		local.open = true;
		const app = await start({ url: local.url, up: false });
		await until(`the page on ${host}`, () => local.isUp());
		await uninstall(app.id);
		await local.stop();
	}
});

test("microphone and camera: the app's own page is let through, a frame of another site is not", async () => {
	const app = await start();
	const ask = `navigator.mediaDevices ? navigator.mediaDevices.getUserMedia({ audio: true }).then(() => "granted", (e) => e.name) : "no mediaDevices"`;
	other.pages["/mic"] = (send) => send(200, "text/html", `<script>(async () => parent.postMessage(await (${ask}), "*"))()</script>`);
	// macOS asks the person first, by the app's name, whoever in the page wants it; then the launcher is asked.
	const prompt = (what) => sh("osascript", "-e", `with timeout of 5 seconds\ntell application "System Events" to tell process "UserNotificationCenter" to ${what}\nend timeout`);
	const asks = () => until("macOS asks", () => { const text = prompt("get value of static texts of window 1").out; return /microphone/i.test(text) && text.trim(); });
	await pi.page(`window.heard = undefined; onmessage = (e) => window.heard = e.data; const f = document.createElement("iframe"); f.allow = "microphone"; f.src = "${other.origin}/mic"; document.body.append(f)`);
	console.log("macOS asks:", await asks());
	prompt('click button "Allow" of window 1');
	const framed = await until("an answer", () => pi.page("return window.heard"));
	console.log("getUserMedia of a frame of another site, allowed by the person:", framed);
	assert.equal(framed, "NotAllowedError");
	for (const [button, expected] of [["Don’t Allow", /^NotAllowedError$/], ["Allow", /^(granted|NotFoundError)$/]]) {
		await quit(app.id);
		await until("gone", () => !pi.isUp());
		sh("tccutil", "reset", "Microphone", bundleId(app.id));
		open(app);
		await until("the page", () => pi.isUp());
		await pi.page(`window.heard = undefined; (${ask}).then((r) => window.heard = r)`);
		await asks();
		screenshot("microphone");
		console.log(button, prompt(`click button "${button}" of window 1`).out.trim());
		const heard = await until("an answer", () => pi.page("return window.heard"));
		console.log(`getUserMedia after ${button}:`, heard);
		assert.match(heard, expected);
	}
	await close(app);
});

// ---- installing over it, removing it

test("an install over the running app: reopened if anything changed, left alone if not", async () => {
	const app = await start();
	const [pid] = pids(app.id);
	let done = await install(folder({ id: app.id, url: pi.url }));
	assert.equal(done.json.ok, true);
	await never("closed", () => pids(app.id)[0] !== pid);
	done = await install(folder({ id: app.id, url: pi.url, name: "Renamed" }));
	assert.equal(basename(done.json.app), "Renamed.app");
	await until("reopened", () => pids(app.id).length === 1 && pids(app.id)[0] !== pid);
	await until("its title", () => ui(app.id, "get name of window 1") === "Renamed");
	assert.ok(!existsSync(app.path));
	// Not one that did not run, and not without --open.
	await quit(app.id);
	await install(folder({ id: app.id, url: pi.url, name: "Third" }));
	await never("opened", () => pids(app.id).length > 0);
	await uninstall(app.id);
});

test("an uninstall while it runs, a dialog open and its page busy, leaves nothing", async () => {
	const app = await start({ start: pi.start("busy") });
	await pi.page(`localStorage.setItem("a", "b"); indexedDB.open("db"); setTimeout(() => { alert("here"); for (;;); }, 0)`);
	await until("the dialog", () => sheet(app.id).includes("here"));
	key(app.id, "+", "command");
	console.log("kept while it ran:", leftovers(app.id));
	const done = await uninstall(app.id);
	assert.deepEqual(done.json, { ok: true, app: app.path });
	assert.equal(pids(app.id).length, 0);
	assert.ok(!existsSync(app.path));
	await never("something came back", () => existsSync(join(homedir(), "Library/WebKit", bundleId(app.id))), 2000);
	assert.deepEqual(leftovers(app.id), []);
});

test("an app that does not answer is ended all the same", async () => {
	const app = await start();
	sh("kill", "-STOP", String(pids(app.id)[0]));
	const done = await uninstall(app.id);
	assert.equal(done.json.ok, true, done.stdout);
	assert.equal(pids(app.id).length, 0);
	assert.deepEqual(leftovers(app.id), []);
});

test("Remove This App asks, then removes it", async () => {
	const app = await start({ name: "Weg damit" });
	const remove = () => execFile("osascript", ["-e", `tell application "System Events" to tell (first process whose bundle identifier is "${bundleId(app.id)}") to click menu item "Remove This App…" of menu 1 of menu bar item "Weg damit" of menu bar 1`]);
	const question = () => until("the question", () => /Remove “Weg damit”/.test(ui(app.id, "get value of static texts of windows as string")));
	ui(app.id, "set frontmost to true");
	remove();
	await question();
	screenshot("remove");
	assert.match(ui(app.id, "get value of static texts of windows as string"), /list on the Pi until it is removed there too/);
	key(app.id, 53);
	await never("removed", () => !existsSync(app.path) || pids(app.id).length === 0);
	remove();
	await question();
	ui(app.id, 'click button "Remove" of (first window whose subrole is "AXDialog")');
	await until("removed", () => !existsSync(app.path) && pids(app.id).length === 0 && leftovers(app.id).length === 0);
});

// ---- the one-liner

test("curl | sh installs, opens, signs in, and leaves no quarantine", async () => {
	const id = newId();
	made.push(id);
	const name = `Ein "Zeiler" & Söhne`;
	const files = (start) => ({
		"install.sh": readFileSync(join(macos, "install.sh")), "pi-app": readFileSync(launcher), "Info.plist": Buffer.from(infoPlist(id, name)), "app.icns": icon(),
		"app.json": Buffer.from(JSON.stringify({ v: 1, id, name, url: pi.url })), start: Buffer.from(start),
	});
	let script = downloadScript(files(pi.start("oneliner")));
	const server = createServer((request, response) => {
		if (request.url === "/app.sh") return response.end(script);
		response.writeHead(404).end("<h1>gone</h1>");
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	const line = (path) =>
		new Promise((resolve) =>
			execFile("/bin/sh", ["-c", `curl -fsSL 'http://127.0.0.1:${server.address().port}${path}' | sh`], (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
	const done = await line("/app.sh");
	console.log("the one-liner:", (script.length / 1024).toFixed(0), "KB", done.stdout.trim(), done.stderr.trim());
	assert.equal(done.code, 0);
	const path = join(homedir(), "Applications/Pi Apps", `${name}.app`);
	assert.equal(done.stdout.trim(), `Installed: ${path}`);
	await until("the page", () => pi.isUp());
	assert.ok(!existsSync(join(dataOf(id), "start")));
	console.log("the bundle's attributes:", sh("xattr", "-lr", path).out.trim() || "none");
	assert.doesNotMatch(sh("xattr", "-lr", path).out, /quarantine/);
	assert.equal(sh("sh", "-c", "ls -d ${TMPDIR:-/tmp}/pi-app.* 2>/dev/null").out.trim(), "", "nothing left in the temporary folder");
	// The same line again: the app comes forward.
	const from = pi.requests.length;
	assert.equal((await line("/app.sh")).code, 0);
	await never("loaded again", () => pi.count("/_pi-roam/sign-in/desktop-app/", from) > 0);
	await uninstall(id);

	// Cut off anywhere, or not there: nothing happens.
	const whole = script;
	for (let part = 1; part < 24; part++) {
		script = whole.slice(0, Math.floor((whole.length * part) / 24));
		await line("/app.sh");
	}
	for (const cut of [1, 2, 6, 12, 13]) {
		script = whole.slice(0, -cut - 1);
		await line("/app.sh");
	}
	await line("/gone");
	assert.ok(!existsSync(path), "a script cut off installed something");
	script = downloadScript({ ...files(""), "app.json": Buffer.from("{}") });
	const bad = await line("/app.sh");
	assert.equal(bad.code, 1);
	assert.match(bad.stderr, /not installed: app\.json is of a version/);
	script = downloadScript(files("")); // none
	assert.equal((await line("/app.sh")).code, 0);
	await until("the page", () => pi.isUp());
	await uninstall(id);
	server.close();
});
