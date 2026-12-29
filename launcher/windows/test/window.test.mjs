import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createTls } from "node:https";
import { createServer as createSocket } from "node:net";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";
import { alive, app, appFolder, ask, boxesOf, buttonOf, cleanUp, closed, folders, holding, installed, launchers, leftovers, logging, noticeOf, opened, ownArguments, pressIn, probe, processes, root, serve, sha, sleep, startMenu, until, windowsOf, wordsOf, work } from "./lib.mjs";

const secret = "SECRETSTART";
const servers = [];
const server = async (...args) => { const s = await serve(...args); servers.push(s); return s; };
afterEach(async () => {
	await cleanUp();
	for (const s of servers.splice(0)) await s.stop();
});
after(() => assert.deepEqual(leftovers(), []));
const jsonOf = (id, name = "app.json") => JSON.parse(readFileSync(join(appFolder(id), name), "utf8"));
const html = (text) => (_, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(text);
const freePort = () => new Promise((done) => { const s = createSocket().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
// The browser's own question to the person, a small window beside the app's.
const questionOf = (id) => { const own = processes().filter((p) => p.command.includes(id)).map((p) => p.pid); return ask("windows", 0, "Chrome_WidgetWin_1").filter((w) => own.includes(w.pid)).flatMap((w) => ask("find", w.hwnd, "wants to")).map((e) => e.name)[0]; };
let logs = 0;
const newLog = () => join(work, `opened ${++logs}.log`);
const linesOf = (log) => { try { return readFileSync(log, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean); } catch { return []; } };

test("the window: title, icon, its own identity for the taskbar, filled by the page", async () => {
	const s = await server({ "/at/x": "<title>the page's title</title>hello" });
	const a = app({ name: "PiTest Fünf 漢 👩‍💻", url: `${s.base}/at/x` });
	await installed(a);
	const { window, page, now } = await opened(a.id, { debug: true });
	await page.is("/at/x");
	assert.equal(now().title, a.name);
	assert.ok(window.icon);
	assert.equal(window.appId, `badlogic.PiApps.${a.id}`);
	assert.equal(window.name, a.name);
	assert.equal(window.iconFile, `${join(appFolder(a.id), "icon.ico")},0`);
	assert.equal(window.command, `"${ownArguments ? logging : join(root, "launcher", jsonOf(a.id, "install.json").launcher, "pi-app.exe")}" --app ${a.id}`);
	const [w, h, dpr] = await page.run("[innerWidth, innerHeight, devicePixelRatio]");
	assert.ok(w * dpr > window.rect[2] - 40 && h * dpr > window.rect[3] - 120, `the page fills it: ${w}x${h} at ${dpr} in ${window.rect}`);
	const button = await until("the taskbar button", () => { const b = ask("find", 0, a.id); return b.length ? b : null; }, 5000).catch(() => null);
	if (button) assert.ok(button[0].name.startsWith(a.name), button[0].name);
	else console.log("no taskbar here: its button was not checked");
	await closed(a.id);
});

test("size, place and maximised are kept; a place off the screen is corrected", async () => {
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` }), file = join(appFolder(a.id), "window.json");
	await installed(a);
	let { window, now } = await opened(a.id);
	probe("move", window.hwnd, 120, 90, 640, 480);
	await until("moved", () => now().rect[2] === 640);
	await closed(a.id);
	assert.deepEqual(jsonOf(a.id, "window.json"), { v: 1, x: 120, y: 90, w: 640, h: 480, maximized: false });
	({ window, now } = await opened(a.id));
	assert.deepEqual(window.rect, [120, 90, 640, 480]);
	probe("show", window.hwnd, 3);
	await until("maximised", () => now().maximized);
	probe("show", window.hwnd, 7);
	await until("minimised", () => now().minimized);
	await closed(a.id);
	assert.deepEqual(jsonOf(a.id, "window.json"), { v: 1, x: 120, y: 90, w: 640, h: 480, maximized: true });
	({ window } = await opened(a.id, { show: 1 }));
	assert.ok(window.maximized && !window.minimized, "never opened minimised");
	await closed(a.id);
	for (const text of ['{"v":1,"x":-30000,"y":-30000,"w":700,"h":500,"maximized":false}', '{"v":1,"x":90000,"y":90000,"w":90000,"h":90000,"maximized":false}', "{", "", `{"v":1,"x":"${"9".repeat(5000)}"}`]) {
		writeFileSync(file, text);
		({ window } = await opened(a.id));
		const [x, y, w, h] = window.rect;
		assert.ok(x > -200 && y >= -8 && x < 20000 && y < 20000 && w >= 300 && h >= 200 && w < 20000, `${text.slice(0, 40)}: ${window.rect}`);
		await closed(a.id);
	}
});

test("one window: started again, twice at once, minimised", async () => {
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const exe = join(root, "launcher", jsonOf(a.id, "install.json").launcher, "pi-app.exe");
	const pids = [1, 2, 3].map(() => ask("launch", 4, exe, "--app", a.id).pid);
	await until("one is left", () => pids.filter(alive).length === 1 && windowsOf(a.id).length === 1);
	const [window] = windowsOf(a.id);
	probe("show", window.hwnd, 7);
	await until("minimised", () => windowsOf(a.id)[0].minimized);
	const again = ask("launch", 4, exe, "--app", a.id).pid;
	await until("restored", () => !windowsOf(a.id)[0].minimized && !alive(again));
	assert.equal(windowsOf(a.id).length, 1);
	// Closed and started in the same moment: the new one waits for the old one's end.
	probe("post", window.hwnd, 0x10, 0);
	const next = ask("launch", 4, exe, "--app", a.id).pid;
	await until("the new window", () => windowsOf(a.id)[0]?.pid === next);
	await closed(a.id);
});

test("two apps on one server: data of their own, kept between starts", async () => {
	const s = await server({ "*": "hello" });
	const apps = ["A", "B"].map((n) => app({ name: `PiTest ${n}`, url: `${s.base}/at/${n}` }));
	for (const a of apps) await installed(a);
	const both = [];
	for (const a of apps) both.push(await opened(a.id, { debug: true }));
	for (const [i, { page }] of both.entries()) { await page.is(`/at/${"AB"[i]}`); assert.deepEqual(await page.run(`(() => { const was = [localStorage.v ?? null, document.cookie]; localStorage.v = "${i}"; document.cookie = "c=${i}; max-age=9999"; return was; })()`), [null, ""]); }
	assert.notEqual(both[0].pid, both[1].pid);
	for (const a of apps) await closed(a.id);
	for (const [i, a] of apps.entries()) { const { page } = await opened(a.id, { debug: true }); await page.is(`/at/${"AB"[i]}`); assert.deepEqual(await page.run("[localStorage.v, document.cookie]"), [String(i), `c=${i}`]); await closed(a.id); }
});

// ---- Links ----

test("an address elsewhere opens in the person's browser and is never requested by the app", async () => {
	const other = await server({ "*": "elsewhere" });
	const x = `${other.base}/once?token=1`;
	const s = await server({
		"*": `<a id=plain href="${x}#part">1</a> <a id=blank target=_blank href="${x}">2</a> <a id=own target=_blank href="/own">3</a> <a id=there href="/redirect">4</a> <a id=mail href="mailto:a@example.com?subject=hi%20there">5</a>
			<form id=form method=post action="${x}"><input type=hidden name=a value=b><button id=post>6</button></form> <a id=scheme href="ms-calculator:">7</a> <a id=file href="file:///C:/Windows/win.ini">8</a>`,
		"/redirect": (_, res) => res.writeHead(302, { location: "/redirect2" }).end(),
		"/redirect2": (_, res) => res.writeHead(307, { location: x }).end(),
	});
	const a = app({ url: `${s.base}/at/x` }), log = newLog();
	await installed(a, { exe: logging });
	const { page } = await opened(a.id, { debug: true, env: { PI_TEST_OPEN_LOG: log } });
	await page.is("/at/x");
	await page.run("window.stays = 1");
	const wanted = [];
	const step = async (what, act, address) => {
		await act();
		if (address) wanted.push(address);
		await until(what, () => linesOf(log).length >= wanted.length, 5000).catch(() => {});
		await sleep(400);
		assert.deepEqual(linesOf(log), wanted, what);
		assert.deepEqual(other.requests, [], `${what}: requested by the app`);
		assert.equal(await page.run("window.stays"), 1, `${what}: the page stays`);
	};
	await step("a link", () => page.click("#plain"), `${x}#part`);
	await step("the same link again", () => page.click("#plain"), `${x}#part`);
	await step("a link to a new window", () => page.click("#blank"), x);
	await step("a new window on the own origin", () => page.click("#own"), `${s.base}/own`);
	assert.equal(s.hits("/own"), 0);
	await step("a redirect to elsewhere", () => page.click("#there"), x);
	assert.deepEqual([s.hits("/redirect"), s.hits("/redirect2")], [1, 1]);
	await step("a script's location", () => page.run(`void (location.href = ${JSON.stringify(x)})`), x);
	await step("a refresh in the page", () => page.run(`void document.head.insertAdjacentHTML("beforeend", '<meta http-equiv=refresh content="0;url=${x}">')`), x);
	await step("a form", () => page.click("#post"), x);
	await step("mailto", () => page.click("#mail"), "mailto:a@example.com?subject=hi%20there");
	await step("window.open after a click", () => page.run(`void window.open(${JSON.stringify(x)})`, true), x);
	await step("window.open without a click", () => page.run(`void setTimeout(() => window.open(${JSON.stringify(x)}), 0)`));
	await step("another program's scheme", () => page.click("#scheme"));
	await step("a file", () => page.click("#file"));
	await step("script", () => page.run("void window.open('javascript:alert(1)')", true));
	await step("nothing", () => page.run("void window.open('about:blank')", true));
	await closed(a.id);
});

test("frames are the page's business: another origin loads in one, its links out go to the browser", async () => {
	const other = await server({ "/frame": "<a id=out target=_blank href='/out'>out</a> <a id=mail href='mailto:b@example.com'>mail</a>framed" });
	const s = await server({ "*": `<iframe src="${other.base}/frame" style="width:300px;height:200px"></iframe>` });
	const a = app({ url: `${s.base}/at/x` }), log = newLog();
	// Without a mail program the browser drops a mailto link of a frame without a word. A build machine has none.
	if (process.env.PI_TEST_REAL_INPUT) for (const args of [["mailto", "/ve", "/d", "URL:mailto"], ["mailto", "/v", "URL Protocol", "/d", ""], ["mailto\\shell\\open\\command", "/ve", "/d", "cmd.exe /c exit"]]) execFileSync("reg", ["add", `HKCU\\Software\\Classes\\${args[0]}`, ...args.slice(1), "/f"]);
	await installed(a, { exe: logging });
	const { page } = await opened(a.id, { debug: true, env: { PI_TEST_OPEN_LOG: log }, args: "--disable-features=IsolateOrigins,site-per-process" });
	await page.is("/at/x");
	await until("the frame", () => other.hits("/frame") === 1);
	await sleep(500);
	const { x, y } = await page.run("(() => { const r = document.querySelector('iframe').getBoundingClientRect(); return { x: r.x, y: r.y }; })()");
	for (const [dx, want] of [[20, `${other.base}/out`], [55, "mailto:b@example.com"]]) {
		for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x: x + 2 + dx, y: y + 2 + 18, button: "left", clickCount: 1 });
		await until(want, () => linesOf(log).includes(want), 4000);
	}
	assert.equal(other.hits("/out"), 0);
	await closed(a.id);
});

test("links with odd but valid addresses on the own origin stay in the app", async () => {
	const s = await server({ "*": "<a id=a href='/100%?q=%zz&u=ü#x y'>odd</a>" });
	const a = app({ url: `${s.base}/at/x` }), log = newLog();
	await installed(a, { exe: logging });
	const { page } = await opened(a.id, { debug: true, env: { PI_TEST_OPEN_LOG: log } });
	await page.is("/at/x");
	await page.click("#a");
	await until("the page", () => s.requests.some((r) => r.url.startsWith("/100%?q=%zz")));
	assert.deepEqual(linesOf(log), []);
	await closed(a.id);
});

// ---- The start address ----

test("a start that works is dropped when the page commits, though the page replaces its address at once", async () => {
	const s = await server({
		"/_pi-roam/sign-in/desktop-app/": html("<script>if (location.hash.includes('SECRET' + 'START')) { document.cookie = 'in=1; path=/; max-age=9999'; location.replace('/at/w/%C3%BC/t/y?app=x'); }</script>"),
		"/at/w/%C3%BC/t/y": html("<script>history.replaceState(null, '', '/elsewhere')</script>the app"),
	});
	const a = app({ name: "PiTest Start", url: `${s.base}/at/w/ü/t/y?app=x` });
	a.start = `${s.base}/_pi-roam/sign-in/desktop-app/#${a.id}.${secret}`;
	await installed(a);
	const { page } = await opened(a.id, { debug: true });
	await page.is("/elsewhere");
	await until("dropped", () => jsonOf(a.id).start === undefined, 3000);
	assert.equal(jsonOf(a.id, "install.json").used, sha(a.start));
	for (const p of processes()) assert.ok(!p.command.includes(secret), `on a command line: ${p.name}`);
	const [window] = windowsOf(a.id);
	assert.ok(!JSON.stringify(window).includes(secret));
	await closed(a.id);
	assert.deepEqual(holding(root, secret), [], "nowhere under Pi Apps, the browser's history included");
	for (const folder of [folders.desktop, startMenu]) assert.ok(!readFileSync(join(folder, "PiTest Start.lnk")).includes(secret));
	const second = await opened(a.id, { debug: true });
	await second.page.is("/elsewhere");
	assert.equal(s.hits("/_pi-roam/sign-in/desktop-app/"), 1);
	assert.equal(await second.page.run("document.cookie"), "in=1", "signed in still");
	await closed(a.id);
});

test("a start that does not get there is kept, and opened again", async () => {
	const s = await server({ "/sign-in": html("<title>no</title>This link does not work."), "/at/x": "the app" });
	const a = app({ url: `${s.base}/at/x` });
	a.start = `${s.base}/sign-in#${secret}`;
	await installed(a);
	for (const count of [1, 2]) {
		const { page } = await opened(a.id, { debug: true });
		await page.is("/sign-in");
		await sleep(300);
		assert.equal(jsonOf(a.id).start, a.start);
		assert.equal(jsonOf(a.id, "install.json").used, undefined);
		assert.equal(s.hits("/sign-in"), count);
		// The address alone, without a page of it, is not enough.
		await page.run("history.pushState(null, '', '/at/x')");
		await sleep(300);
		assert.equal(jsonOf(a.id).start, a.start);
		await closed(a.id);
	}
});

test("a start while the Pi is away is kept, never shown, and works once it is back", async () => {
	const port = await freePort();
	const a = app({ url: `http://127.0.0.1:${port}/at/x` });
	a.start = `http://127.0.0.1:${port}/sign-in#${secret}`;
	await installed(a);
	const { now } = await opened(a.id);
	const words = await until("the notice", () => noticeOf(now()));
	assert.ok(!words.includes(secret) && !words.includes("sign-in"), words);
	assert.equal(jsonOf(a.id).start, a.start);
	const s = await server({ "/sign-in": html("<script>location.replace('/at/x')</script>"), "/at/x": "the app" }, port);
	await until("the page", () => s.hits("/at/x"), 10000);
	await until("dropped", () => jsonOf(a.id).start === undefined);
	await until("the notice is gone", () => noticeOf(now()) === null);
	await closed(a.id);
});

// ---- The launcher's own page ----

test("the Pi not reachable: says so, tries again by itself and on the button", async () => {
	const port = await freePort();
	const a = app({ url: `http://127.0.0.1:${port}/at/x` });
	await installed(a);
	const { now, page } = await opened(a.id, { debug: true });
	const words = await until("the notice", () => noticeOf(now()));
	assert.match(words, /^127\.0\.0\.1 cannot be reached\n.*tries again by itself/s);
	assert.ok(buttonOf(now(), "Try again"));
	let s = await server({ "/at/x": "back" }, port);
	const begun = Date.now();
	pressIn(now(), "Try again");
	await until("the page", () => s.hits("/at/x") && noticeOf(now()) === null, 3000);
	assert.ok(Date.now() - begun < 3000, "at once");
	await s.stop();
	await page.run("void location.reload()");
	await until("the notice again", () => noticeOf(now()));
	s = await server({ "/at/x": "back again" }, port);
	await until("by itself", () => noticeOf(now()) === null, 9000);
	assert.equal(await page.run("document.body.textContent"), "back again");
	await closed(a.id);
});

test("502, 503 and 504 are not reachable; other errors with a page are the page's, those without get words", async () => {
	let code = 502, body = "bad gateway";
	const s = await server({ "/at/x": (_, res) => res.writeHead(code, { "content-type": "text/html" }).end(body) });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { now, page } = await opened(a.id, { debug: true });
	for (const [c, b] of [[502, "bad gateway"], [503, ""], [504, "timeout"]]) {
		[code, body] = [c, b];
		await until(`the notice for ${c}`, () => /cannot be reached/.test(noticeOf(now()) ?? ""), 8000);
		const before = s.hits("/at/x");
		await until("a try by itself", () => s.hits("/at/x") > before, 8000);
	}
	[code, body] = [404, "the page's own words"];
	await until("the page's own", () => noticeOf(now()) === null, 8000);
	assert.equal(await page.run("document.body.textContent"), body);
	[code, body] = [500, ""];
	await page.run("void location.reload()");
	assert.match(await until("words", () => noticeOf(now())), /answered with an error\nIt said 500\./);
	[code, body] = [200, "well again"];
	pressIn(now(), "Try again");
	await until("well", () => noticeOf(now()) === null);
	await closed(a.id);
});

test("a server whose certificate is not valid is not opened", async () => {
	const key = join(work, "key.pem"), cert = join(work, "cert.pem");
	const openssl = [process.env.OPENSSL, "C:\\Program Files\\Git\\usr\\bin\\openssl.exe", "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe"].find((p) => p && existsSync(p));
	execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost"], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
	const s = await server({ "*": "secret page" }, 0, (handler) => createTls({ key: readFileSync(key), cert: readFileSync(cert) }, handler));
	const a = app({ url: `https://127.0.0.1:${s.port}/at/x` });
	await installed(a);
	const { now } = await opened(a.id);
	assert.match(await until("the notice", () => noticeOf(now())), /cannot be trusted\nIts certificate is not valid/);
	assert.equal(s.requests.length, 0);
	await closed(a.id);
});

test("a first page that leads to another origin: a notice names it, nothing is requested or opened there", async () => {
	const other = await server({ "*": "sign in at the proxy" });
	let lead = true;
	const s = await server({ "/at/x": (_, res) => (lead ? res.writeHead(302, { location: `http://localhost:${other.port}/login?next=1` }).end() : res.end("the app")) });
	const a = app({ url: `${s.base}/at/x` }), log = newLog();
	await installed(a, { exe: logging });
	const { now } = await opened(a.id, { env: { PI_TEST_OPEN_LOG: log } });
	assert.match(await until("the notice", () => noticeOf(now())), /^127\.0\.0\.1 goes on to localhost\n/);
	await sleep(500);
	assert.deepEqual([other.requests, linesOf(log)], [[], []]);
	lead = false;
	pressIn(now(), "Try again");
	await until("the page", () => noticeOf(now()) === null);
	await closed(a.id);
});

test("the page's process or the browser ended: says so, Try again brings the page back", async () => {
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { now, page, pid } = await opened(a.id, { debug: true });
	await page.is("/at/x");
	const back = async (what) => {
		const before = s.hits("/at/x");
		assert.match(await until(`the notice: ${what}`, () => noticeOf(now())), /^This page stopped working\n/);
		await sleep(300);
		assert.equal(s.hits("/at/x"), before, "not by itself");
		pressIn(now(), "Try again");
		await until("the page again", () => s.hits("/at/x") > before && noticeOf(now()) === null);
	};
	const child = (type) => processes().find((p) => p.command.includes(a.id) && p.name === "msedgewebview2.exe" && (type ? p.command.includes(`--type=${type}`) : !p.command.includes("--type=")));
	process.kill(child("renderer").pid);
	await back("page");
	process.kill(child("").pid);
	await back("browser");
	assert.equal(now().pid, pid, "the same window");
	assert.deepEqual(boxesOf(pid), []);
	await closed(a.id);
});

test("F5 reloads, also when the page takes the key (Ctrl+R and zoom: desktop.test.mjs)", async () => {
	const s = await server({ "*": "<body tabindex=0>hello<script>onkeydown = (e) => { window.last = e.key; if (window.take) e.preventDefault(); }</script>" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { now, page } = await opened(a.id, { debug: true });
	await page.is("/at/x");
	await page.run("window.take = 1");
	probe("key", now().hwnd, 0x74);
	await until("reloaded by F5", () => s.hits("/at/x") === 2, 5000);
	await page.is("/at/x");
	await closed(a.id);
});

// ---- What pages ask of a window ----

test("alert, confirm and prompt", async () => {
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { page } = await opened(a.id, { debug: true });
	await page.is("/at/x");
	await page.send("Page.enable");
	for (const [ask_, answer, want] of [["alert('a')", {}, undefined], ["confirm('b')", { accept: true }, true], ["confirm('c')", { accept: false }, false], ["prompt('d', 'e')", { accept: true, promptText: "ü" }, "ü"]]) {
		const said = page.run(ask_, true), count = page.events.filter((e) => e.method === "Page.javascriptDialogOpening").length;
		await until("the dialog", () => page.events.filter((e) => e.method === "Page.javascriptDialogOpening").length > count - 1 && page.events.at(-1)?.method === "Page.javascriptDialogOpening");
		await page.send("Page.handleJavaScriptDialog", { accept: true, ...answer });
		assert.equal(await said, want, ask_);
	}
	await closed(a.id);
});

test("the file picker gives the page the file", async () => {
	const s = await server({ "*": "<input id=f type=file><script>f.onchange = async () => { window.got = f.files[0].name + ':' + await f.files[0].text(); }</script>" });
	const a = app({ url: `${s.base}/at/x` }), file = join(work, "für dich.txt");
	writeFileSync(file, "inside");
	await installed(a);
	const { page, window } = await opened(a.id, { debug: true });
	await page.is("/at/x");
	await page.click("#f");
	const box = await until("the Open dialog", () => ask("windows", 0, "#32770").find((w) => processes().some((p) => p.pid === w.pid && p.command.includes(a.id))) );
	assert.notEqual(box.hwnd, window.hwnd);
	await sleep(500);
	assert.equal(probe("pick", box.hwnd, file).trim(), "1");
	assert.equal(await until("the file", () => page.run("window.got")), "für dich.txt:inside");
	await closed(a.id);
});

test("microphone and camera: the app's own origin asks the person, another origin is refused", async () => {
	const other = await server({ "*": "<script>navigator.mediaDevices.getUserMedia({audio:true}).then(() => 'yes', (e) => e.name).then((r) => parent.postMessage(r, '*'))</script>" });
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { page, now } = await opened(a.id, { debug: true, args: "--use-fake-device-for-media-stream" });
	await page.is("/at/x");
	// Pressing Allow needs real input: desktop.test.mjs, on a build machine.
	for (const [kind, words] of [["audio", /microphone/], ["video", /camera/]]) {
		await page.run(`window.got = null; void navigator.mediaDevices.getUserMedia({ ${kind}: true }).then(() => { window.got = "yes"; }, (e) => { window.got = e.name; })`);
		await until(`the question for ${kind}`, () => questionOf(a.id)?.match(words), 8000);
		await sleep(500);
		assert.equal(await page.run("window.got"), null, "nothing before the answer");
		await page.run("void location.reload()");
		await until("the question gone", () => !questionOf(a.id));
		await page.is("/at/x");
	}
	// As another origin: localhost is not 127.0.0.1. The frame is not lent the right, then is.
	for (const allow of ["", "microphone"]) {
		const got = await page.run(`new Promise((done) => { onmessage = (e) => done(e.data); const f = document.createElement("iframe"); f.allow = ${JSON.stringify(allow)}; f.src = "http://localhost:${other.port}/"; document.body.append(f); setTimeout(() => done("no answer"), 4000); })`);
		console.log(`a frame of another origin, allow="${allow}": ${got}`);
		if (!allow) assert.equal(got, "NotAllowedError");
	}
	await closed(a.id);
});

test("without the WebView2 Runtime: words with the address to get it", async () => {
	const a = app();
	await installed(a);
	const empty = join(work, "no runtime");
	const exe = ownArguments ? logging : join(root, "launcher", jsonOf(a.id, "install.json").launcher, "pi-app.exe");
	const { pid } = JSON.parse(execFileSync(join(import.meta.dirname, "..", "obj", "probe.exe"), ["launch", "4", exe, "--app", a.id], { encoding: "utf8", env: { ...process.env, WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: empty, PI_TEST_NO_RUNTIME: "1" } }));
	const box = await until("the words", () => boxesOf(pid)[0]);
	assert.match(wordsOf(box), /needs Microsoft's WebView2 Runtime[\s\S]*https:\/\/developer\.microsoft\.com\/microsoft-edge\/webview2\//);
	probe("press", buttonOf(box, "OK").hwnd);
	await until("its end", () => !alive(pid));
	assert.ok(!existsSync(join(appFolder(a.id), "web")));
});

test("window.close() closes the window", async () => {
	const s = await server({ "*": "hello" });
	const a = app({ url: `${s.base}/at/x` });
	await installed(a);
	const { page, pid } = await opened(a.id, { debug: true });
	await page.is("/at/x");
	await page.run("void setTimeout(() => close(), 50)");
	await until("closed", () => !alive(pid));
	assert.ok(launchers().length);
});
