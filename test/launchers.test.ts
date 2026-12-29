// The launchers in the repository (`launcher/`) against what the plugin makes for them: the built files are the ones
// their build noted, the Windows one is a windowed program a download can carry, and the Mac's templates take every file.
// Skipped where a launcher isn't there. What they do on a computer is their own tests' and test/real.test.ts'.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type AppId, appJson, windowsDownload } from "../app-file.ts";
import { icnsFile, icoFile } from "../icon-files.ts";
import { downloadScript, macFiles } from "../mac-files.ts";
import { checkedIcon } from "../png.ts";
import { ICON, mine, mineSignedIn, pluginCopy, request, signedIn, world } from "./world.ts";

const LAUNCHER = fileURLToPath(new URL("../launcher", import.meta.url));
const at = (path: string) => join(LAUNCHER, path);
const having = (...paths: string[]) => {
	const missing = paths.find((path) => !existsSync(at(path)));
	return { skip: missing === undefined ? false : `no launcher/${missing}` };
};

const EXE = "bin/pi-app.exe";
const MAC = "bin/pi-app-macos";
const SUMS = "bin/SHA256SUMS";
const TEMPLATES = ["macos/install.sh", "macos/uninstall.sh", "macos/Info.plist.template", "macos/download.sh.template"];

it("are the files their builds noted", having(EXE, MAC, SUMS), async () => {
	const sums = await readFile(at(SUMS), "utf8");
	for (const path of [EXE, MAC]) {
		const hash = createHash("sha256")
			.update(await readFile(at(path)))
			.digest("hex");
		assert.match(sums, new RegExp(`^${hash} [ *]${path.slice(4)}$`, "m"));
	}
});

it("the Windows launcher is a 64-bit windowed program without a trailer of its own", having(EXE), async () => {
	const exe = await readFile(at(EXE));
	assert.equal(exe.toString("latin1", 0, 2), "MZ");
	const head = exe.readUInt32LE(0x3c);
	assert.equal(exe.toString("latin1", head, head + 4), "PE\0\0");
	assert.equal(exe.readUInt16LE(head + 4), 0x8664, "x64");
	assert.equal(exe.readUInt16LE(head + 24 + 68), 2, "windowed: no console flashes");
	assert.notEqual(exe.toString("latin1", exe.length - 8), "PIAPP001");
	const file = Buffer.from(windowsDownload(exe, Buffer.from("{}"), Buffer.from("icon")));
	assert.deepEqual(file.subarray(0, exe.length), exe);
	assert.equal(file.length, exe.length + 2 + 4 + 16);
});

it("the Mac launcher is for both processors", having(MAC), async () => {
	const file = await readFile(at(MAC));
	assert.equal(file.readUInt32BE(0), 0xcafebabe, "a universal binary");
	const kinds = Array.from({ length: file.readUInt32BE(4) }, (_, index) => file.readUInt32BE(8 + 20 * index));
	assert.deepEqual(kinds.sort(), [0x01000007, 0x0100000c].sort());
});

it("the Mac's templates take every file, and nothing of them is left open", having(...TEMPLATES), async () => {
	const text = async (path: string) => readFile(at(path), "utf8");
	const id = "k3v9x2m4q8" as AppId;
	const origin = "https://pi.example.test";
	const files = macFiles({
		...{ id, name: "Müller & <Söhne> 家 🦊", template: await text("macos/Info.plist.template") },
		...{ launcher: Buffer.from("launcher"), icns: icnsFile(checkedIcon(ICON)) },
		json: appJson({ id, name: "Müller", url: `${origin}/x` }),
		start: `${origin}/#${id}.secret`,
	});
	const plist = Buffer.from(files.get("Info.plist")!).toString();
	assert.ok(!plist.includes("{{"));
	assert.ok(plist.includes(`<string>io.github.badlogic.pi-apps.${id}</string>`));
	assert.ok(plist.includes("<string>Müller &#38; &#60;Söhne&#62; 家 🦊</string>"));
	const install = await readFile(at("macos/install.sh"));
	const script = downloadScript(
		await text("macos/download.sh.template"),
		new Map([...files, ["install.sh", install]]),
	);
	assert.ok(!script.includes("{{"));
	const lines = script.split("\n");
	for (const [name, bytes] of [...files, ["install.sh", install] as const])
		assert.ok(lines.includes(Buffer.from(bytes).toString("base64")), `${name} is a line of its own`);
	for (const word of ["Müller", "pi.example.test", "secret"]) assert.ok(!script.includes(word), word);
});

it("the server hands both out", having(EXE, MAC, SUMS, ...TEMPLATES), async () => {
	const plugin = await pluginCopy(true);
	const w = await world(plugin);
	try {
		const args = { workspace: w.home, name: "Trial", icon: ICON };
		const me = await signedIn(w, w.me);
		const windows = await mineSignedIn(w, me, (apps, ctx) => apps.download({ ...args, system: "windows" }, ctx));
		assert.ok(windows.kind === "windows");
		const file = Buffer.from(await (await request(w, windows.url)).arrayBuffer());
		const exe = await readFile(at(EXE));
		assert.deepEqual(file.subarray(0, exe.length), exe);
		const icon = icoFile(checkedIcon(ICON));
		assert.deepEqual(file.subarray(file.length - 16 - icon.length, file.length - 16), Buffer.from(icon));
		const mac = await mine(w, w.me, (apps, ctx) => apps.download({ ...args, system: "macos" }, ctx));
		assert.ok(mac.kind === "macos");
		const script = await (await request(w, /'https:\/\/[^/]+([^']+)'/.exec(mac.command)![1]!)).text();
		assert.ok(script.includes((await readFile(at(MAC))).toString("base64")));
	} finally {
		await w.server.close(context);
		await rm(plugin, { recursive: true, force: true });
	}
});
