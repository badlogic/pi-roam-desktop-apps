// What the tests share: folders to install from, the scripts run, the app on the screen.
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { icon, infoPlist } from "./plugin.mjs";

export const macos = fileURLToPath(new URL("..", import.meta.url));
/** The launcher tested: the one just built, or PI_APP. */
export const launcher = process.env.PI_APP ?? join(macos, "build/pi-app");
export const shots = process.env.SHOTS ?? join(macos, "build/shots");
export const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "pi-app-test-")));
export const newId = () => "test" + randomBytes(8).toString("hex");
export const bundleId = (id) => `io.github.badlogic.pi-apps.${id}`;
export const dataOf = (id, home = homedir()) => join(home, "Library/Application Support/Pi Apps", id);
export const appsOf = (home = homedir()) => join(home, "Applications/Pi Apps");

/** A folder as the server makes it; `files` replaces its files, null leaves one out. */
export function folder({ id = newId(), name = "Budget", url = "https://pi.example/at/x?app=y", start, files = {} } = {}) {
	const dir = temp();
	const all = {
		"pi-app": readFileSync(launcher),
		"Info.plist": infoPlist(id, name),
		"app.icns": icon(),
		"app.json": JSON.stringify({ v: 1, id, name, url }),
		...(start === undefined ? {} : { start }),
		...files,
	};
	for (const [file, data] of Object.entries(all)) if (data !== null) writeFileSync(join(dir, file), data, { mode: 0o644 });
	return dir;
}

const answer = (code, stdout, stderr) => {
	const last = stdout.split("\n").filter((line) => line.trim()).at(-1);
	let json;
	try {
		json = JSON.parse(last);
	} catch {
		json = { notJson: last };
	}
	return { code, json, stdout, stderr };
};

/** Runs install.sh or uninstall.sh (or a changed copy, by its path); resolves with its exit code and its JSON. */
export function script(name, args, { home, env = {} } = {}) {
	const file = name.startsWith("/") ? name : join(macos, name);
	return new Promise((resolve) => {
		const child = execFile(
			"/bin/sh",
			[file, ...args],
			{ env: { ...process.env, HOME: home ?? homedir(), ...env }, encoding: "utf8" },
			(error, stdout, stderr) => resolve(answer(error ? (error.code ?? error.signal) : 0, stdout, stderr)),
		);
		child.stdin.end();
	});
}
export const install = (dir, options = {}) => script("install.sh", options.open ? [dir, "--open"] : [dir], options);
/** As the plugin does when the Pi knows already. */
export const uninstall = (id, options) => script("uninstall.sh", [id, "--known"], options);
export const uninstallAndTell = (id, options) => script("uninstall.sh", [id], options);

export const sh = (command, ...args) => {
	const done = spawnSync(command, args, { encoding: "utf8" });
	return { code: done.status, out: (done.stdout ?? "") + (done.stderr ?? "") };
};

/** Waits until `check` gives something true, and gives it. */
export async function until(what, check, ms = 15000) {
	const end = Date.now() + ms;
	let last;
	for (;;) {
		try {
			const value = await check();
			if (value) return value;
		} catch (error) {
			last = error;
		}
		if (Date.now() > end) throw new Error(`waited ${ms} ms for: ${what}${last ? ` (${last.message})` : ""}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}
/** Gives `check` time to become true, and fails if it does. */
export async function never(what, check, ms = 1500) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await check()) throw new Error(`happened: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

// ---- the screen

let toolPath;
export function tool(...args) {
	if (!toolPath) {
		mkdirSync(join(macos, "build"), { recursive: true });
		toolPath = join(macos, "build/tool");
		if (!existsSync(toolPath)) execFileSync("xcrun", ["swiftc", "-swift-version", "5", "-o", toolPath, join(macos, "test/tool.swift")]);
	}
	return execFileSync(toolPath, args.map(String), { encoding: "utf8" }).trim();
}

export const pids = (id) => tool("apps", bundleId(id)).split("\n").filter(Boolean).map(Number);

/** System Events on the app's process: `ui(id, "name of window 1")`. */
export function ui(id, what) {
	const done = spawnSync(
		"osascript",
		["-e", `with timeout of 10 seconds\ntell application "System Events" to tell (first process whose bundle identifier is "${bundleId(id)}")\n${what}\nend tell\nend timeout`],
		{ encoding: "utf8" },
	);
	if (done.status !== 0) throw new Error(`System Events: ${done.stderr.trim()}`);
	return done.stdout.trim();
}
/** A key, with modifiers as AppleScript names them. */
export const key = (id, key, ...using) => {
	ui(id, "set frontmost to true");
	return ui(
		id,
		`${typeof key === "number" ? `key code ${key}` : `keystroke "${key}"`}${using.length ? ` using {${using.map((m) => `${m} down`).join(", ")}}` : ""}`,
	);
};

export const frame = (id) => {
	const line = tool("windows", pids(id)[0]).split("\n")[0];
	if (!line) return undefined;
	const [x, y, width, height] = line.split(" ").map(Number);
	return { x, y, width, height };
};

let shot = 0;
export function screenshot(name) {
	mkdirSync(shots, { recursive: true });
	const file = basename(process.argv[1] ?? "").split(".")[0];
	sh("screencapture", "-x", join(shots, `${file}-${String(++shot).padStart(2, "0")}-${name}.png`));
}

export async function quit(id) {
	if (pids(id).length === 0) return;
	sh("osascript", "-e", `with timeout of 5 seconds\ntell application id "${bundleId(id)}" to quit\nend timeout`);
	await until("the app quit", () => pids(id).length === 0, 8000);
}
