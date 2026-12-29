// install.sh and uninstall.sh, each in a home folder of its own; what needs the app on the screen is in window.test.mjs.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { appsOf, bundleId, dataOf, folder, install, launcher, macos, newId, script, sh, temp, uninstall } from "./lib.mjs";

const url = "https://pi.example/at/x?app=y";
const secret = "https://pi.example/_pi-roam/sign-in/desktop-app/#app.SECRETSECRET";
const mode = (path) => (statSync(path).mode & 0o777).toString(8);
const bundles = (home) => (existsSync(appsOf(home)) ? readdirSync(appsOf(home)) : []);
const plist = (bundle, key) => sh("plutil", "-extract", key, "raw", "-o", "-", join(bundle, "Contents/Info.plist")).out.replace(/\n$/, "");
const good = (done) => {
	assert.equal(done.code, 0, `${done.stdout}\n${done.stderr}`);
	assert.equal(done.json.ok, true);
	assert.deepEqual(Object.keys(done.json), ["ok", "app"]);
	return done.json.app;
};
const bad = (done, why) => {
	assert.equal(done.code, 1, done.stdout);
	assert.equal(done.json.ok, false);
	assert.deepEqual(Object.keys(done.json), ["ok", "error"]);
	assert.match(done.json.error, why);
	assert.doesNotMatch(done.stdout + done.stderr, /SECRETSECRET/);
};

test("installs what the contract says", async () => {
	const home = temp();
	const id = newId();
	const dir = folder({ id, url, start: `${secret}\n` });
	const done = await install(dir, { home });
	const app = good(done);
	assert.equal(app, join(appsOf(home), "Budget.app"));
	assert.deepEqual(bundles(home), ["Budget.app"]);
	assert.deepEqual(readdirSync(join(app, "Contents")).sort(), ["Info.plist", "MacOS", "Resources", "_CodeSignature"]);
	assert.deepEqual(readdirSync(join(app, "Contents/Resources")).sort(), ["app.icns", "app.json"]);
	assert.equal(plist(app, "CFBundleIdentifier"), bundleId(id));
	assert.equal(plist(app, "CFBundleExecutable"), "pi-app");
	assert.equal(plist(app, "CFBundleIconFile"), "app");
	assert.equal(mode(join(app, "Contents/MacOS/pi-app")), "755");
	assert.equal(sh("codesign", "--verify", "--strict", "--verbose=2", app).code, 0);
	assert.match(sh("codesign", "-dvv", app).out, new RegExp(`Identifier=${bundleId(id)}[\\s\\S]*Signature=adhoc`));
	// The start address: in its own file for the person alone, in no other, and out of the folder it came in.
	const start = join(dataOf(id, home), "start");
	assert.equal(readFileSync(start, "utf8"), secret);
	assert.equal(mode(start), "600");
	assert.equal(mode(dataOf(id, home)), "700");
	assert.ok(!existsSync(join(dir, "start")));
	assert.equal(spawnSync("grep", ["-rl", "SECRETSECRET", home], { encoding: "utf8" }).stdout.trim(), start);
	assert.doesNotMatch(done.stdout + done.stderr, /SECRETSECRET/);
	assert.ok(!existsSync(join(home, "Library/Application Support/Pi Apps/.lock")));
	const place = readFileSync(join(dataOf(id, home), "place"), "utf8").split("\n");
	assert.equal(place[1], String(statSync(app).ino));
	assert.equal(place[2], app);
});

test("the same again changes nothing, a new launcher or icon does", async () => {
	const home = temp();
	const id = newId();
	const app = good(await install(folder({ id }), { home }));
	const inode = statSync(app).ino;
	good(await install(folder({ id }), { home }));
	assert.equal(statSync(app).ino, inode, "the same bundle");
	const { icon } = await import("./plugin.mjs");
	good(await install(folder({ id, files: { "app.icns": icon([1, 2, 3]) } }), { home }));
	assert.notEqual(statSync(app).ino, inode);
	assert.deepEqual(readFileSync(join(app, "Contents/Resources/app.icns")), icon([1, 2, 3]));
	assert.deepEqual(bundles(home), ["Budget.app"]);
});

test("a new name replaces the old bundle, also one the person renamed", async () => {
	const home = temp();
	const id = newId();
	good(await install(folder({ id, name: "Budget" }), { home }));
	assert.equal(good(await install(folder({ id, name: "Money" }), { home })), join(appsOf(home), "Money.app"));
	assert.deepEqual(bundles(home), ["Money.app"]);
	renameSync(join(appsOf(home), "Money.app"), join(appsOf(home), "Mine.app"));
	good(await install(folder({ id, name: "Money" }), { home }));
	assert.deepEqual(bundles(home), ["Money.app"]);
	good(await install(folder({ id, name: "money" }), { home }));
	assert.deepEqual(bundles(home), ["money.app"]);
	assert.equal(plist(join(appsOf(home), "money.app"), "CFBundleName"), "money");
});

test("a name another has gets a number, and keeps it", async () => {
	const home = temp();
	const [a, b, c] = [newId(), newId(), newId()];
	good(await install(folder({ id: a }), { home }));
	assert.equal(good(await install(folder({ id: b }), { home })), join(appsOf(home), "Budget (2).app"));
	assert.equal(good(await install(folder({ id: b }), { home })), join(appsOf(home), "Budget (2).app"));
	// A disk that does not tell case apart has one place for both.
	assert.equal(good(await install(folder({ id: c, name: "BUDGET" }), { home })), join(appsOf(home), "BUDGET (3).app"));
	good(await uninstall(a, { home }));
	assert.deepEqual(bundles(home).sort(), ["BUDGET (3).app", "Budget (2).app"]);
	assert.equal(good(await install(folder({ id: b }), { home })), join(appsOf(home), "Budget.app"));
	assert.deepEqual(bundles(home).sort(), ["BUDGET (3).app", "Budget.app"]);
});

test("what is not ours stays: an app, a file, a link of that name", async () => {
	const home = temp();
	mkdirSync(join(appsOf(home), "Budget.app/Contents"), { recursive: true });
	writeFileSync(join(appsOf(home), "Budget.app/Contents/keep"), "x");
	writeFileSync(join(appsOf(home), "Budget (2).app"), "a file");
	sh("ln", "-s", "/nowhere", join(appsOf(home), "Budget (3).app"));
	const id = newId();
	assert.equal(good(await install(folder({ id }), { home })), join(appsOf(home), "Budget (4).app"));
	good(await uninstall(id, { home }));
	assert.deepEqual(bundles(home).sort(), ["Budget (2).app", "Budget (3).app", "Budget.app"]);
	assert.ok(existsSync(join(appsOf(home), "Budget.app/Contents/keep")));
});

for (const name of [
	`Mario's "Budget"`, "Bücher & Geld", "U\u0308ber", "家計簿", "🧮 Zahlen", "👨‍👩‍👧‍👦", "漢".repeat(80), "🧮".repeat(80), "é".repeat(80), "x".repeat(80), "CON", "nul", "Notes.", "a...",
	"..", ".hidden", "a/b", "a:b", "back\\slash", "$(touch /tmp/pwned)`id`", "%s%n \\n", "-rf", "--open", "* ? [a]", "<b>&amp;</b>", "{{id}} {{name}}", "a.app", "שלום", "\u200b", "~", "$& $1",
])
	test(`the name ${JSON.stringify(name.length > 40 ? `${name.slice(0, 4)}… (${[...name].length})` : name)}`, async () => {
		const home = temp();
		const id = newId();
		const app = good(await install(folder({ id, name }), { home }));
		assert.ok(existsSync(join(app, "Contents/MacOS/pi-app")), app);
		assert.equal(bundles(home).length, 1);
		assert.ok(app.startsWith(appsOf(home) + "/") && !app.slice(appsOf(home).length + 1).includes("/"));
		assert.equal(plist(app, "CFBundleName"), name);
		assert.equal(plist(app, "CFBundleDisplayName"), name);
		assert.equal(JSON.parse(readFileSync(join(app, "Contents/Resources/app.json"), "utf8")).name, name);
		assert.equal(sh("codesign", "--verify", "--strict", app).code, 0);
		// A second app of that name still fits, and the first is found again.
		const other = newId();
		assert.match(good(await install(folder({ id: other, name }), { home })), / \(2\)\.app$/);
		good(await install(folder({ id, name }), { home }));
		assert.equal(bundles(home).length, 2);
		assert.equal((await uninstall(id, { home })).json.app, app);
		assert.equal(bundles(home).length, 1);
		assert.ok(!existsSync("/tmp/pwned"));
	});

test("a bad folder installs nothing and leaves the app of before", async () => {
	const home = temp();
	const id = newId();
	const app = good(await install(folder({ id }), { home }));
	const inode = statSync(app).ino;
	const files = (files) => folder({ id, start: secret, files });
	const cases = [
		[files({ "app.json": "{" }), /not a JSON/],
		[files({ "app.json": JSON.stringify({ v: 1, id: "../../../..", name: "x", url }) }), /id is not/],
		[files({ "pi-app": null }), /no pi-app/],
		[files({ "Info.plist": null }), /no Info\.plist/],
		[files({ "app.icns": null }), /no app\.icns/],
		[files({ "app.json": null }), /no app\.json/],
		[files({ "app.icns": "x" }), /not an icon/],
		[files({ "pi-app": "not a program" }), /does not run/],
		[files({ "pi-app": readFileSync(launcher).subarray(0, 60000) }), /does not run/],
		[files({ start: "https://evil.example/#SECRETSECRET" }), /another origin/],
		["/nowhere", /has no/],
		[macos, /has no/],
	];
	for (const [dir, why] of cases) bad(await install(dir, { home }), why);
	for (const args of [[], [folder({ id }), "--opne"], [folder({ id }), "--open", "x"], [""]]) bad(await script("install.sh", args, { home }), /Usage|has no/);
	assert.equal(statSync(app).ino, inode);
	assert.deepEqual(bundles(home), ["Budget.app"]);
	assert.ok(!existsSync(join(dataOf(id, home), "start")), "a refused start address is not kept");
});

test("a relative folder, an odd path, no write or run bits on its files", async () => {
	const home = temp();
	const dir = folder({});
	const odd = join(temp(), `an "odd" folder's näme $HOME`);
	renameSync(dir, odd);
	for (const file of readdirSync(odd)) chmodSync(join(odd, file), 0o444);
	good(await install(odd, { home }));
	const plain = folder({ name: "Relative" });
	const done = spawnSync("/bin/sh", [join(macos, "install.sh"), "."], { cwd: plain, env: { ...process.env, HOME: home }, encoding: "utf8" });
	assert.equal(done.status, 0, done.stdout);
});

test("a home folder with an odd name", async () => {
	const home = join(temp(), `Jürgen's "home" \\ 家`);
	mkdirSync(home);
	const id = newId();
	assert.equal(good(await install(folder({ id }), { home })), join(appsOf(home), "Budget.app"));
	assert.equal((await uninstall(id, { home })).json.app, join(appsOf(home), "Budget.app"));
});

test("says why it can't: no home, root, an old macOS, a folder it can't write to", async () => {
	bad(await script("install.sh", [folder()], { home: "" }), /home folder/);
	bad(await script("install.sh", [folder()], { home: "/nowhere" }), /home folder/);
	bad(await script("uninstall.sh", [newId()], { home: "relative" }), /home folder/);
	const old = join(temp(), "install.sh");
	writeFileSync(old, readFileSync(join(macos, "install.sh"), "utf8").replace("sw_vers -productVersion", "echo 13.7.1"));
	bad(await script(old, [folder()], { home: temp() }), /macOS 14/);
	const home = temp();
	mkdirSync(join(home, "Applications"));
	chmodSync(join(home, "Applications"), 0o500);
	bad(await install(folder({ start: secret }), { home }), /could not be made/);
	if (spawnSync("sudo", ["-n", "true"]).status === 0) {
		const done = spawnSync("sudo", ["-n", "HOME=" + home, "/bin/sh", join(macos, "install.sh"), folder()], { encoding: "utf8" });
		assert.match(done.stdout, /not as root/);
	}
});

test("files a browser downloaded: the bundle has no quarantine", async () => {
	const home = temp();
	const dir = folder();
	for (const file of readdirSync(dir)) sh("xattr", "-w", "com.apple.quarantine", "0083;0;Safari;", join(dir, file));
	const app = good(await install(dir, { home }));
	assert.doesNotMatch(sh("xattr", "-lr", app).out, /quarantine/);
});

test("a move that fails puts the old app back and keeps no secret", async () => {
	const home = temp();
	const id = newId();
	const app = good(await install(folder({ id }), { home }));
	const inode = statSync(app).ino;
	const broken = join(temp(), "install.sh");
	const text = readFileSync(join(macos, "install.sh"), "utf8");
	assert.ok(text.includes('mv "$new" "$target"'));
	writeFileSync(broken, text.replace('mv "$new" "$target"', "false"));
	bad(await script(broken, [folder({ id, start: secret })], { home }), /moved to its place/);
	assert.equal(statSync(app).ino, inode);
	assert.deepEqual(bundles(home), ["Budget.app"]);
	assert.ok(!existsSync(join(dataOf(id, home), "start")));
	// The old one can't be moved away at all.
	sh("chflags", "uchg", app);
	bad(await install(folder({ id, start: secret, files: { "app.icns": (await import("./plugin.mjs")).icon([9, 9, 9]) } }), { home }), /could not be replaced/);
	bad(await uninstall(id, { home }), /could not be removed/);
	sh("chflags", "nouchg", app);
	assert.equal(statSync(app).ino, inode);
	assert.ok(!existsSync(join(dataOf(id, home), "start")));
	good(await uninstall(id, { home }));
});

test("a start address: replaced by a newer one, dropped if it worked before", async () => {
	const home = temp();
	const id = newId();
	const start = join(dataOf(id, home), "start");
	good(await install(folder({ id, start: secret }), { home }));
	good(await install(folder({ id, start: `${secret}2` }), { home }));
	assert.equal(readFileSync(start, "utf8"), `${secret}2`);
	good(await install(folder({ id }), { home }));
	assert.equal(readFileSync(start, "utf8"), `${secret}2`, "an install without one keeps it");
	// As the app does once it worked.
	sh("rm", start);
	writeFileSync(join(dataOf(id, home), "used"), createHash("sha256").update(secret).digest("hex"));
	good(await install(folder({ id, start: `${secret}\n` }), { home }));
	assert.ok(!existsSync(start), "the used one does not come back");
	good(await install(folder({ id, start: `${secret}3` }), { home }));
	assert.equal(readFileSync(start, "utf8"), `${secret}3`);
});

test("what a killed install leaves is cleared, and its lock is no lock", async () => {
	const home = temp();
	const id = newId();
	mkdirSync(join(appsOf(home), ".new-abc123/new.app/Contents"), { recursive: true });
	mkdirSync(join(home, "Library/Application Support/Pi Apps"), { recursive: true });
	writeFileSync(join(home, "Library/Application Support/Pi Apps/.lock"), "99999\n");
	good(await install(folder({ id }), { home }));
	assert.deepEqual(bundles(home), ["Budget.app"]);
	// Killed at any moment: the next install works, and one whole bundle or none is there in between.
	for (let ms = 20; ms < 1000; ms += 35) {
		const dir = folder({ id, name: `Budget ${ms}`, start: secret });
		const child = spawn("/bin/sh", [join(macos, "install.sh"), dir], { env: { ...process.env, HOME: home }, stdio: "ignore", detached: true });
		const gone = new Promise((resolve) => child.on("exit", resolve));
		await new Promise((resolve) => setTimeout(resolve, ms));
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch {}
		await gone;
		for (const bundle of bundles(home).filter((b) => b.endsWith(".app"))) assert.equal(sh("codesign", "--verify", "--strict", join(appsOf(home), bundle)).code, 0, bundle);
	}
	good(await install(folder({ id, name: "Last" }), { home }));
	assert.deepEqual(bundles(home), ["Last.app"]);
});

test("many at once: every app gets a name, one app one bundle", async () => {
	const home = temp();
	const ids = Array.from({ length: 6 }, newId);
	const apps = await Promise.all(ids.map((id) => install(folder({ id }), { home })));
	assert.equal(new Set(apps.map(good)).size, 6);
	assert.equal(bundles(home).length, 6);
	assert.deepEqual(new Set(bundles(home).map((b) => plist(join(appsOf(home), b), "CFBundleIdentifier"))), new Set(ids.map(bundleId)));
	const id = newId();
	(await Promise.all([1, 2, 3, 4, 5].map((n) => install(folder({ id, name: `Name ${n}` }), { home })))).forEach(good);
	assert.equal(bundles(home).filter((b) => b.startsWith("Name")).length, 1);
	const mixed = await Promise.all([install(folder({ id, name: "Mixed" }), { home }), uninstall(id, { home }), install(folder({ id, name: "Mixed" }), { home }), uninstall(id, { home })]);
	mixed.forEach((done) => assert.equal(done.json.ok, true, done.stdout));
	assert.ok(bundles(home).filter((b) => b === "Mixed.app").length <= 1);
	assert.ok(bundles(home).every((b) => !b.startsWith(".new")));
	for (const each of [...ids, id]) assert.equal((await uninstall(each, { home })).json.ok, true);
	assert.ok(!existsSync(appsOf(home)));
	assert.ok(!existsSync(join(home, "Library/Application Support/Pi Apps")));
});

test("uninstall: only its own, also renamed; unknown is fine; no id is no path", async () => {
	const home = temp();
	const [a, b] = [newId(), newId()];
	good(await install(folder({ id: a, start: secret }), { home }));
	good(await install(folder({ id: b, name: "Other", start: secret }), { home }));
	assert.deepEqual((await uninstall(newId(), { home })).json, { ok: true, app: null });
	for (const wrong of ["", ".", "..", "/", "*", "short", "a".repeat(33), "ABCDEFGHIJK", "abcdefghij/..", "abcdefghij ", "abcdefghij\n", "../abcdefghij", "äbcdefghijk"])
		bad(await uninstall(wrong, { home }), /not an app's id/);
	bad(await script("uninstall.sh", [], { home }), /not an app's id/);
	for (const args of [[a, b], [a, "--know"], [a, "--known", "--left"], [a, ""]]) bad(await script("uninstall.sh", args, { home }), /Usage/);
	assert.deepEqual((await script("uninstall.sh", [a, "--left"], { home })).json, { ok: true, app: null });
	assert.equal(bundles(home).length, 2, "--left leaves an app that is there");
	assert.deepEqual(bundles(home).sort(), ["Budget.app", "Other.app"]);
	renameSync(join(appsOf(home), "Budget.app"), join(appsOf(home), "Mine 'renamed'.app"));
	assert.equal((await uninstall(a, { home })).json.app, join(appsOf(home), "Mine 'renamed'.app"));
	assert.deepEqual(bundles(home), ["Other.app"]);
	assert.ok(!existsSync(dataOf(a, home)));
	assert.ok(existsSync(join(dataOf(b, home), "start")));
	// The person moved it to the Trash: what it saved still goes.
	sh("rm", "-rf", join(appsOf(home), "Other.app"));
	assert.deepEqual((await uninstall(b, { home })).json, { ok: true, app: null });
	assert.ok(!existsSync(dataOf(b, home)));
	assert.deepEqual((await uninstall(b, { home })).json, { ok: true, app: null });
	assert.equal(lstatSync(home).isDirectory(), true);
});
