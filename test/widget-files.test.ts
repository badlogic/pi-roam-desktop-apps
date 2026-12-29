// A widget that works with a file of the person's computer, in the window an app opens: a real widget in its sandboxed
// frame, a real file, the browser's own file input, drop and download. What the systems' windows add to it (their
// dialogs, a drop from Explorer or Finder) is the launchers' to test.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type FrameSession, frameSession } from "./frame-session.ts";
import { type PageWorld, pageWorld, saveTo, says, shot, shown, WINDOW } from "./page-world.ts";
import { BY, pluginCopy } from "./world.ts";

let w: PageWorld;
let plugin: string;
let frame: FrameSession;

before(async () => {
	plugin = await pluginCopy();
});
afterEach(async () => {
	frame.close();
	const { errors } = w.page.browser;
	await w.close();
	assert.deepEqual(errors, []);
});
after(() => rm(plugin, { recursive: true, force: true }));

/** Reads a file in slices, never whole, and saves it with its first bytes changed. */
const WIDGET = `<!doctype html>
<style>body { margin: 0; font: 16px sans-serif } #zone { height: 200px; background: #cde; padding: 1rem }</style>
<div id="zone"><label>Open a file <input type="file" id="input"></label><p id="says">Or drop one here.</p></div>
<button id="save" disabled>Save</button>
<script>
	const SLICE = 8 * 1024 * 1024;
	let file;
	const use = async (chosen, how) => {
		file = chosen;
		const began = performance.now();
		let read = 0;
		for (let at = 0; at < file.size; at += SLICE) read += (await file.slice(at, at + SLICE).arrayBuffer()).byteLength;
		const text = (part) => part.text();
		globalThis.found = {
			how, name: file.name, read, ms: performance.now() - began,
			first: await text(file.slice(0, 5)), last: await text(file.slice(-3)),
		};
		says.textContent = how + " " + file.name + ", " + read + " bytes";
		save.disabled = false;
	};
	input.onchange = () => use(input.files[0], "opened");
	zone.ondragover = (event) => event.preventDefault();
	zone.ondrop = (event) => { event.preventDefault(); use(event.dataTransfer.files[0], "dropped"); };
	save.onclick = async () => { globalThis.saved = await pi.download(new Blob(["EDITED", file.slice(6)]), "edited " + file.name); };
</script>`;

/** The window of an app of the widget, and DevTools on its frame. */
async function opened() {
	w = await pageWorld(plugin, WINDOW);
	const b = w.page.browser;
	const thing = await w.server.host.root(async (ctx) => {
		const args = { workspace: w.home, name: "Cutter", input: { html: WIDGET }, by: BY };
		return (await makeThing(await ctx.get(Things, {}), WidgetKind, args, ctx)).thing;
	}, context);
	await w.page.open(`/at/w/${w.home}/t/${thing}?app=badlogic.desktop-apps.window`);
	await b.wait(shown(FRAME));
	await b.settled(FRAME);
	frame = await frameSession(b);
	await frame.wait("typeof pi === 'object' && document.readyState === 'complete'");
	await saveTo(w, await folder("saved"));
	return b;
}

const FRAME = "[data-html-widgets-view] iframe";
const folder = async (name: string) => {
	const path = join(w.server.home, name);
	await mkdir(path, { recursive: true });
	return path;
};

/** A file of \`size\` bytes that starts with "first" and ends with "end". */
async function fileOf(name: string, size: number): Promise<string> {
	const path = join(await folder("mine"), name);
	const file = await open(path, "w");
	await file.write("first of it");
	await file.write("end", size - 3);
	await file.close();
	return path;
}

type Found = {
	readonly how: string;
	readonly name: string;
	readonly read: number;
	readonly ms: number;
	readonly first: string;
	readonly last: string;
};
async function found(how: string): Promise<Found> {
	await frame.wait(`globalThis.found?.how === ${JSON.stringify(how)}`);
	return frame.evaluate<Found>("found");
}

async function choose(path: string): Promise<void> {
	const { result } = (await frame.call("Runtime.evaluate", { expression: "input" })) as {
		readonly result: { readonly objectId: string };
	};
	await frame.call("DOM.setFileInputFiles", { files: [path], objectId: result.objectId });
}

/** Drops \`path\` on the page where the widget's frame is, as the system does: the page gets it, and leads it there. */
async function drop(path: string): Promise<void> {
	const b = w.page.browser;
	const { x, y } = await b.box(FRAME);
	const at = { x: x + 100, y: y + 150 };
	const data = { items: [], files: [path], dragOperationsMask: 1 };
	for (const type of ["dragEnter", "dragOver", "drop"]) await b.call("Input.dispatchDragEvent", { type, ...at, data });
}

/** Presses the widget's Save and answers Pi's question with \`answer\`. */
async function save(answer: string): Promise<void> {
	const b = w.page.browser;
	const { x, y } = await b.box(FRAME);
	const button = await frame.evaluate<{ x: number; y: number }>(
		"(({ x, y }) => ({ x, y }))(save.getBoundingClientRect())",
	);
	const at = { x: x + button.x + 10, y: y + button.y + 10, button: "left", clickCount: 1 };
	for (const type of ["mousePressed", "mouseReleased"]) await b.call("Input.dispatchMouseEvent", { type, ...at });
	await b.wait(shown("[data-html-widgets-download]"));
	await b.settled("[data-html-widgets-download]");
	const pressed = `[...document.querySelectorAll("button")].find((button) => button.innerText.trim() === ${JSON.stringify(answer)})`;
	await b.wait(`${pressed} !== undefined`);
	await b.evaluate(`${pressed}.click()`);
}

/** The one file saved, once it is whole. */
async function savedFile(size: number): Promise<string> {
	for (;;) {
		const names = await readdir(join(w.server.home, "saved"));
		const path = names[0] && join(w.server.home, "saved", names[0]);
		if (names.length === 1 && path && !path.endsWith(".crdownload") && (await stat(path)).size === size) return path;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

/** Whether this Pi is one before `pi.download` (1.12.0 is), so that no widget saves anything there. */
async function savesNothing(t: TestContext): Promise<boolean> {
	if (await frame.evaluate("typeof pi.download === 'function'")) return false;
	t.skip("this Pi's widgets have no pi.download");
	return true;
}

async function hashOf(path: string, start = 0): Promise<string> {
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path, { start })) hash.update(chunk as Buffer);
	return hash.digest("hex");
}

it("a file chosen or dropped reaches the widget in the window, which stays where it is", async () => {
	const b = await opened();
	await choose(await fileOf("chosen.txt", 100));
	const chosen = await found("opened");
	assert.deepEqual([chosen.name, chosen.read, chosen.first, chosen.last], ["chosen.txt", 100, "first", "end"]);
	const address = await b.evaluate("location.href");
	await drop(await fileOf("dropped.txt", 200));
	const dropped = await found("dropped");
	assert.deepEqual([dropped.name, dropped.read, dropped.first, dropped.last], ["dropped.txt", 200, "first", "end"]);
	assert.equal(await b.evaluate("location.href"), address, "the page stays");
	await shot(w, "widget-file");
	assert.equal(await b.evaluate(says("Cutter")), false, "nothing of Pi around it");
});

it("what the widget saves is asked about first; Cancel saves nothing, Save the whole file", async (t) => {
	await opened();
	if (await savesNothing(t)) return;
	await choose(await fileOf("chosen.txt", 200));
	await found("opened");
	await save("Cancel");
	await frame.wait("globalThis.saved === false");
	assert.deepEqual(await readdir(join(w.server.home, "saved")), []);
	await save("Save");
	await frame.wait("globalThis.saved === true");
	const path = await savedFile(200);
	assert.match(path, /edited chosen\.txt$/);
	assert.equal(await hashOf(path, 6), await hashOf(join(w.server.home, "mine/chosen.txt"), 6));
});

const LARGE = 400 * 1024 * 1024;

it("a file of 400 MB opens and is read whole, in slices", { timeout: 120_000 }, async () => {
	await opened();
	await drop(await fileOf("video.bin", LARGE));
	const { read, first, last, ms } = await found("dropped");
	assert.deepEqual([read, first, last], [LARGE, "first", "end"]);
	console.log(`400 MB: read in ${Math.round(ms)} ms`);
});

it("a file of 400 MB is saved whole", { timeout: 120_000 }, async (t) => {
	await opened();
	if (await savesNothing(t)) return;
	const path = await fileOf("video.bin", LARGE);
	await drop(path);
	await found("dropped");
	const began = performance.now();
	await save("Save");
	const saved = await savedFile(LARGE);
	console.log(`400 MB: saved in ${Math.round(performance.now() - began)} ms`);
	assert.equal(await hashOf(saved, 6), await hashOf(path, 6));
});
