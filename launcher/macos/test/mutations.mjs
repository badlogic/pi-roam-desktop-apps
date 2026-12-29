// Breaks each rule on purpose and runs the test that is there for it: it has to fail. On a Mac, as window.test.mjs.
// `node test/mutations.mjs [words]...` takes only those whose name has one of the words.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const macos = fileURLToPath(new URL("..", import.meta.url));
const [page, app, file, dialogs, downloads] = ["Page", "App", "AppFile", "Dialogs", "Downloads"].map((name) => `src/${name}.swift`);
const removing = "src/Removing.swift";
const w = "window", s = "scripts", r = "rules", f = "files", d = "removing";
const [shard, shards] = (process.env.SHARD ?? "1/1").split("/").map(Number);
// [what is broken, file, from, to, test file, its test's name]
const all = [
	["the start address stays after it worked", page, "if app.isReached(web.url) { startWorked() }", "", w, "the first start signs in"],
	["the start address goes at the first page", page, "if app.isReached(web.url) { startWorked() }", "startWorked()", w, "did not work is kept"],
	["the start address goes by the address bar", page, "if app.isReached(web.url) { startWorked() }", 'watch = web.observe(\\.url) { [weak self] _, _ in MainActor.assumeIsolated { if let self, self.committed, self.app.isReached(self.web.url) { self.startWorked() } } }\n\t}\n\tprivate var watch: NSKeyValueObservation?\n\tfunc unused() {', w, "only shows the app's address"],
	["a used start address is opened again", file, "used == Self.hash(start)", 'used == ""', w, "did not work is kept"],
	["the page may go anywhere", page, "if !target.isMainFrame || origin == app.origin { return .allow }", "return .allow", w, "links to other places"],
	["scripts open links without a click", page, "guard started || gesture.map({ ProcessInfo.processInfo.systemUptime - $0 < Self.gestureLasts }) == true", "guard started || Self.gestureLasts > 0", w, "links to other places"],
	["one click opens many links", page, "\t\tgesture = nil\n", "", w, "links to other places"],
	["any scheme is opened", page, 'guard ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { return false }', "", w, "links to other places"],
	["a second process may run", file, "return flock(file, LOCK_EX | LOCK_NB) == 0 || errno != EWOULDBLOCK", "return true", w, "a second start"],
	["attachments are shown", page, "isFile || !response.canShowMIMEType", "!response.canShowMIMEType", f, "each download asks"],
	["an error's page is saved as the file", downloads, "status >= 400", "status >= 4000", f, "each download asks"],
	["it is written straight over the old file", downloads, 'completionHandler(folder.appending(path: "download"))', "try? FileManager.default.removeItem(at: target); completionHandler(target)", f, "a save that fails or is cut off"],
	["it quits over a running download", app, "guard page?.isDownloading == true else { return true }", "return true", f, "a save that fails or is cut off"],
	["the context menu's downloads are dropped", page, "@objc(_webView:contextMenuDidCreateDownload:)", "@objc", f, "context menu"],
	["a proxy's error is shown", page, "[502, 503, 504]", "[599]", w, "the Pi goes and comes back"],
	["it does not try again by itself", page, "MainActor.assumeIsolated { self?.tryAgain() }", "_ = self", w, "the Pi goes and comes back"],
	["an ended page stays empty", page, 'say("The page stopped"', 'if app.id.isEmpty { say("", "", again: nil) }; if !app.id.isEmpty { return }; say("The page stopped"', w, "process ended"],
	["a redirect elsewhere leaves an empty window", page, "if !outside(url), !committed {", "if !outside(url), false {", w, "sends the first page elsewhere"],
	["any frame gets the microphone", dialogs, "asks.allSatisfy { $0 == app.origin } ? .grant : .deny", "asks.isEmpty ? .deny : .grant", w, "microphone and camera"],
	["nobody gets the microphone", dialogs, "asks.allSatisfy { $0 == app.origin } ? .grant : .deny", "asks.isEmpty ? .grant : .deny", w, "microphone and camera"],
	["a frame's dialog is not named", dialogs, "if frame.isMainFrame || origin == app?.origin {", "if true {", w, "alert, confirm, prompt"],
	["it quits at once", app, "deadline: .now() + 0.8", "deadline: .now()", w, "signed in and remembered"],
	["the window's place is not kept", app, 'window.setFrameAutosaveName("window")', "", w, "the window's place"],
	["the zoom is not kept", page, 'UserDefaults.standard.set(factor, forKey: "zoom")', "", w, "reload, zoom"],
	["a bad app.json opens", file, 'default: throw Refused("\\(what) is neither https nor on this computer.")', "default: break", w, "breaks a rule"],
	["http anywhere is an address", file, 'default: throw Refused("\\(what) is neither https nor on this computer.")', "default: break", r, "http://pi.example/x"],
	["installs run at once", "install.sh", 'shlock -f "$data/.lock" -p $$', "true", s, "many at once"],
	["another's name is taken", "install.sh", 'if [ "$(owner "$target")" = "$bundle" ]; then break; fi', "break", s, "a name another has|what is not ours"],
	["the old name stays", "install.sh", 'mv "$old" "$work/old-$count.app"', "true", s, "a new name replaces"],
	["the used start address comes back", "install.sh", '!= "$(cat "$mine/used" 2>/dev/null)"', '!= "never"', s, "a start address: replaced"],
	["the start address is open to others", "install.sh", "umask 077", "umask 022", s, "installs what the contract says"],
	["the running app is not closed", "install.sh", "\t\tquit || fail", "\t\ttrue || fail", w, "an install over the running app"],
	["it is reopened though nothing changed", "install.sh", 'if [ -n "$start" ] || ! diff -r "$target" "$new" >/dev/null 2>&1; then', "if true; then", w, "an install over the running app"],
	["quarantine comes along", "install.sh", 'cat "$folder/pi-app" >"$new/Contents/MacOS/pi-app"', 'cp -p "$folder/pi-app" "$new/Contents/MacOS/pi-app"', s, "files a browser downloaded"],
	["uninstall leaves the app running", "uninstall.sh", '\n\nquit || fail "The running app', '\n\ntrue || fail "The running app', w, "an uninstall while it runs"],
	["uninstall leaves WebKit's folders", "uninstall.sh", '"$library/WebKit/$bundle"', '"$library/WebKit/none"', w, "an uninstall while it runs"],
	["uninstall takes any id", "uninstall.sh", "'' | *[!a-z0-9]*) fail", "never) fail", s, "uninstall: only its own"],
	["the folder is not remembered", downloads, "\t\t\tSelf.folder = chosen.deletingLastPathComponent()\n", "", f, "each download asks"],
	["a file dropped beside opens in the window", page, "if !target.isMainFrame || origin == app.origin { return .allow }", "if !target.isMainFrame || origin == app.origin || url.isFileURL { return .allow }", f, "a drop nobody takes"],
	["folders can't be chosen", dialogs, "panel.canChooseDirectories = parameters.allowsDirectories", "panel.canChooseDirectories = false", f, "several files, a folder"],
	["one file only", dialogs, "panel.allowsMultipleSelection = parameters.allowsMultipleSelection", "panel.allowsMultipleSelection = false", f, "several files, a folder"],
	["the menu does not tell the Pi", app, "farewell = Farewell(app) { [weak self] why in self?.uninstall(app, told: why == nil) }", "uninstall(app, told: true)", d, "asks once, tells the Pi"],
	["it waits for the Pi without end", removing, "seconds: TimeInterval = 5", "seconds: TimeInterval = 60", d, "can't be told"],
	["it does not say that the Pi was not told", app, "elif [ \"$4\" = false ]", "elif false", d, "can't be told"],
	["uninstall.sh tells nobody", "uninstall.sh", 'if [ -z "$option" ]; then', "if false; then", d, "uninstall.sh tells the Pi"],
	["uninstall.sh tells what is known", "uninstall.sh", 'if [ -z "$option" ]; then', "if true; then", d, "uninstall.sh tells the Pi"],
	["an app that was moved is not found", "uninstall.sh", "moved() { sed -n", "moved() { false && sed -n", d, "still somewhere"],
	["nothing is swept at a start", app, "\t\t\tSweep.run(own: app.id)\n", "", d, "once it left the Trash"],
	["the Trash counts as gone", removing, 'return lstat("/.vol/\\(info.st_dev)/\\(number)", &info) == 0 || errno != ENOENT', "return number == Place(of: Bundle.main.bundleURL)?.number", d, "once it left the Trash"],
	["a disk that is away counts as gone", removing, 'guard let disk = disks[place.disk] else { note("kept, its disk is not here"); continue }', "let disk = disks[place.disk] ?? myDisk", d, "a disk that is not here"],
	["another copy counts for nothing", removing, "if isKnownElsewhere(AppFile.bundlePrefix + id)", "if false", d, "still somewhere"],
	["any folder is swept", removing, "where id != own && isID(id) &&", "where id != own &&", d, "touches nothing"],
	["an app that runs is swept", "uninstall.sh", 'if [ "$option" = --left ] && {', "if false && {", d, "touches nothing"],
].filter(([what]) => process.argv.length < 3 || process.argv.slice(2).some((words) => what.includes(words)))
	// A third of them by SHARD=1/3, beside each other on three Macs.
	.filter((_, n) => n % shards === shard - 1);

/** Runs one test in `folder`: whether it passed, and why not. */
function run(folder, tests, name) {
	const pattern = name.split("|").map((part) => part.replace(/[.*+?^${}()[\]\\]/g, "\\$&")).join("|");
	const done = spawnSync("node", ["--test", "--test-reporter=spec", `--test-name-pattern=${pattern}`, `test/${tests}.test.mjs`], { cwd: folder, encoding: "utf8", timeout: 240000 });
	const failed = /ℹ fail [1-9]/.test(done.stdout);
	const why = /(?:AssertionError.*(?:\n\s*\n?.*){0,2}|Error: .*)/.exec(done.stdout.split("failing tests:")[1] ?? "")?.[0] ?? "";
	return { passed: done.status === 0 && /ℹ pass [1-9]/.test(done.stdout), failed, why: why.replaceAll(/\s+/g, " ").slice(0, 160) };
}
function build(folder) {
	const done = spawnSync("sh", ["build.sh"], { cwd: folder, encoding: "utf8" });
	return done.status === 0 ? undefined : (/error: .*/.exec(done.stderr + done.stdout)?.[0] ?? "it does not build");
}

const missed = [];
const miss = (what) => {
	console.log(`MISSED: ${what}`);
	missed.push(what);
};
/** A broken launcher or script may leave its app running, or its data: the next test starts without. */
function tidy() {
	spawnSync("pkill", ["-KILL", "-f", "/pi-app( |$)"]);
	const data = join(homedir(), "Library/Application Support/Pi Apps");
	for (const id of existsSync(data) ? readdirSync(data).filter((name) => /^test[0-9a-f]{16}$/.test(name)) : [])
		spawnSync("sh", [join(macos, "uninstall.sh"), id, "--known"]);
}
if (build(macos)) throw new Error("the launcher itself does not build");
// A test that fails anyway proves nothing: each has to pass with nothing broken, alone as it runs below.
const passes = new Map();
for (const [what, path, from, to, tests, name] of all) {
	const key = `${tests} ${name}`;
	if (!passes.has(key)) passes.set(key, run(macos, tests, name));
	if (!passes.get(key).passed) {
		miss(`${what}: its test fails with nothing broken: ${passes.get(key).why}`);
		continue;
	}
	const copy = join(mkdtempSync(join(tmpdir(), "pi-app-broken-")), "macos");
	cpSync(macos, copy, { recursive: true });
	const text = readFileSync(join(copy, path), "utf8");
	if (text.split(from).length !== 2) {
		miss(`${what}: its text is there ${text.split(from).length - 1} times`);
		continue;
	}
	writeFileSync(join(copy, path), text.replace(from, () => to));
	const error = path.endsWith(".test.mjs") ? undefined : build(copy);
	if (error) {
		miss(`${what}: ${error}`);
		continue;
	}
	const { failed, why } = run(copy, tests, name);
	if (failed) console.log(`caught: ${what} (${why})`);
	else miss(what);
	tidy();
}
console.log(missed.length ? `Not caught:\n${missed.join("\n")}` : `All ${all.length} caught.`);
process.exit(missed.length ? 1 : 0);
