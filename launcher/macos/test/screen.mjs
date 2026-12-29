// What the tests of the app on the screen share: a Pi, an app that opens it, the mouse, the keys, the panels.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test as nodeTest } from "node:test";
import { bundleId, dataOf, folder, frame, install, key, newId, pids, screenshot, sh, tool, ui, uninstall, until } from "./lib.mjs";
import { startPi } from "./pi.mjs";

export const test = (name, body) =>
	nodeTest(name, { timeout: 180000 }, async (t) => {
		try {
			await body(t);
		} catch (error) {
			screenshot("failed");
			throw error;
		}
	});
export const pi = await startPi();
// Its page shows without a sign-in, where a test does not close it.
pi.open = true;
export const other = await startPi({ host: "127.0.0.1" });
export const made = [];
export const sha = (text) => createHash("sha256").update(text).digest("hex");
export const APP = (r) => !/Safari\/|Chrome\//.test(r.agent);

/** Installs an app and opens it; `up`: waits for its page. */
export async function start({ id = newId(), name = "Budget", url = pi.url, open = true, up = true, ...rest } = {}) {
	made.push(id);
	const done = await install(folder({ id, name, url, ...rest }), { open });
	assert.equal(done.code, 0, done.stdout + done.stderr);
	if (open && up) await until("the page", () => pi.isUp());
	return { id, path: done.json.app, start: join(dataOf(id), "start"), used: join(dataOf(id), "used") };
}
export const open = (app) => sh("open", app.path);
export const close = async (app) => {
	await uninstall(app.id);
	await until("the page went", () => !pi.isUp());
};
export const sheet = (id) => ui(id, "get value of static texts of sheet 1 of window 1");
export const press = (id, button) => ui(id, `click button "${button}" of sheet 1 of window 1`);
export const noSheet = (id) => until("no sheet", () => ui(id, "count sheets of window 1") === "0");
export const notice = (id) => ui(id, "get value of static texts of window 1");

/** Clicks an element of the page with the mouse, as a person does. */
export async function click(id, selector, how = "click") {
	ui(id, "set frontmost to true");
	const at = await place(id, selector);
	tool(how, at.x, at.y);
}
/** Where an element of the page is on the screen; `inWidget` one of its frame. */
export async function place(id, selector, inWidget = false) {
	const [x, y, height, width] = inWidget
		? await (async () => {
				const [fx, fy] = await pi.frame(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 40), r.y + r.height / 2]`);
				return await pi.page(`const r = document.querySelector("#widget").getBoundingClientRect(); return [r.x + 1 + ${fx}, r.y + 1 + ${fy}, innerHeight, innerWidth]`);
			})()
		: await pi.page(`const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "center" });
		const r = e.getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 40), r.y + r.height / 2, innerHeight, innerWidth]`);
	const f = await until("a window", () => frame(id));
	const zoom = f.width / width;
	return { x: f.x + x * zoom, y: f.y + f.height - (height - y) * zoom };
}
/** Puts HTML into the page. */
export const put = (html) => pi.page(`document.querySelector("#stage").innerHTML = ${JSON.stringify(html)}`);


// ---- the system's panels

// Found by name anywhere in the app: macOS 26 has a panel's buttons deeper in it than macOS 15.
const button = (id, name) => tool("find", pids(id)[0], name);
export const panel = (id, name) => until(`a panel with ${name}`, () => ui(id, "count sheets of window 1") !== "0" && button(id, name));
/** Clicks a button of a panel, again if it was still moving. */
export async function pressIn(id, name) {
	const at = await until(`the button ${name}`, () => button(id, name));
	const [x, y, w, h] = at.split(" ").map(Number);
	tool("click", x + w / 2, y + h / 2);
}
/** Types a path into the panel that is open: it goes to that folder, or takes that file. */
export async function goTo(id, path) {
	// Keys pressed while a panel moves in are lost.
	await until("the path field", () => ui(id, "count sheets of sheet 1 of window 1") !== "0" || (key(id, "g", "command", "shift"), false));
	sh("sh", "-c", `printf %s "$1" | LC_ALL=en_US.UTF-8 pbcopy`, "sh", path);
	const end = path.normalize("NFC").replaceAll(/[^ -~]/g, "").slice(-12);
	await until("the path", () => {
		key(id, "a", "command");
		key(id, "v", "command");
		return ui(id, "get value of text fields of sheet 1 of sheet 1 of window 1").replaceAll(/[^ -~]/g, "").includes(end);
	});
	key(id, 36);
	await until("the path taken", () => ui(id, "count sheets of sheet 1 of window 1") === "0");
}
/** Opens files in the picker that is open. */
export async function pick(id, path) {
	await until("the picker", () => ui(id, "count sheets of window 1") !== "0");
	await goTo(id, path);
	await until("the file chosen", () => ui(id, "count sheets of window 1") === "0" || (key(id, 36), false));
}
/** Saves in the panel that is open; gives the name it suggested. */
export async function save(id, { to, replace = false, shot } = {}) {
	await panel(id, "Save");
	const suggested = tool("field", pids(id)[0]);
	if (to) await goTo(id, to);
	if (shot) screenshot(shot);
	// Clicked until the panel took it: a click while it moves in is lost.
	const took = () => (replace ? button(id, "Replace") : ui(id, "count sheets of window 1") === "0" || !button(id, "Save"));
	await until("the panel takes Save", async () => took() || (await pressIn(id, "Save"), await until("", took, 1500).then(() => true, () => false)));
	if (replace) await until("the question answered", async () => !button(id, "Replace") || (await pressIn(id, "Replace"), false));
	return suggested;
}

// A test that failed leaves nothing for the next one.
afterEach(async () => {
	for (const id of made.splice(0)) if (existsSync(dataOf(id)) || pids(id).length) await uninstall(id);
	Object.assign(pi, { status: 0, startPage: undefined, first: undefined, replaces: true, open: true });
	await until("the page went", () => !pi.isUp());
});
after(async () => {
	await pi.stop();
	await other.stop();
});

/** What is left of an app in the person's Library and the system's temporary folders. */
export const leftovers = (id) =>
	sh("sh", "-c", `find ~/Library "$(getconf DARWIN_USER_CACHE_DIR)" "$(getconf DARWIN_USER_TEMP_DIR)" -name '*${id}*' 2>/dev/null; true`)
		.out.split("\n").filter((line) => line && !/pi-app-test-/.test(line));

