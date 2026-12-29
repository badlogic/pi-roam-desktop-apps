// The launchers in the repository (`launcher/`) against what the plugin makes for them: the built files are the ones
// their build noted, the Windows one is a windowed program a download can carry, and the Mac's templates take every file.
// Skipped where a launcher isn't there. What they do on a computer is their own tests' and test/real.test.ts'.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { type AppId, appJson, windowsDownload } from "../app-file.ts";
import { answerOf } from "../computers.ts";
import { icnsFile, icoFile } from "../icon-files.ts";
import { downloadScript, macFiles } from "../mac-files.ts";
import { checkedIcon } from "../png.ts";
import { HOST, ICON, mine, mineSignedIn, pluginCopy, request, signedIn, type World, world } from "./world.ts";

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

for (const path of [EXE, MAC])
	it(`${path} is the file its build noted`, having(path), async () => {
		const hash = createHash("sha256")
			.update(await readFile(at(path)))
			.digest("hex");
		assert.match(await readFile(at(SUMS), "utf8"), new RegExp(`^${hash} [ *]${path.slice(4)}$`, "m"));
	});

it("nothing is noted that isn't there", having(SUMS), async () => {
	const noted = (await readFile(at(SUMS), "utf8")).trim().split("\n");
	for (const line of noted) assert.ok(existsSync(at(`bin/${line.slice(66)}`)), line);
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

/** Runs `work` on a Pi whose plugin has the repository's own launchers. */
async function withLaunchers(work: (w: World) => Promise<void>): Promise<void> {
	const plugin = await pluginCopy(true);
	const w = await world(plugin);
	try {
		await work(w);
	} finally {
		await w.close();
		await rm(plugin, { recursive: true, force: true });
	}
}

it("the server hands the Windows one out", having(EXE), () =>
	withLaunchers(async (w) => {
		const args = { workspace: w.home, name: "Trial", icon: ICON, system: "windows" as const };
		const me = await signedIn(w, w.me);
		const windows = await mineSignedIn(w, me, (apps, ctx) => apps.download(args, ctx));
		assert.ok(windows.kind === "windows");
		const file = Buffer.from(await (await request(w, windows.url)).arrayBuffer());
		const exe = await readFile(at(EXE));
		assert.deepEqual(file.subarray(0, exe.length), exe);
		const icon = icoFile(checkedIcon(ICON));
		assert.deepEqual(file.subarray(file.length - 16 - icon.length, file.length - 16), Buffer.from(icon));
	}),
);

it("the server hands the Mac's out, with its scripts and a start", having(MAC, ...TEMPLATES), () =>
	withLaunchers(async (w) => {
		const args = { workspace: w.home, name: "Trial", icon: ICON, system: "macos" as const };
		const mac = await mine(w, w.me, (apps, ctx) => apps.download(args, ctx));
		assert.ok(mac.kind === "macos");
		const script = await (await request(w, /'https:\/\/[^/]+([^']+)'/.exec(mac.command)![1]!)).text();
		for (const path of [MAC, "macos/install.sh"])
			assert.ok(script.includes((await readFile(at(path))).toString("base64")), path);
		assert.ok(!script.includes("{{"));
		assert.ok(
			script.split("\n").some((line) => {
				const text = Buffer.from(/[\w+/=]{40,}/.exec(line)?.[0] ?? "", "base64").toString();
				return text.startsWith(`https://${HOST}/_pi-roam/sign-in/desktop-app/#${mac.app}.`);
			}),
			"its start",
		);
	}),
);

it("the Mac's uninstall.sh takes what the plugin passes", having("macos/uninstall.sh"), async () => {
	// Elsewhere than on a Mac it goes no further than its arguments, which is what is asked here.
	const run = (...args: string[]) => {
		const { stdout } = spawnSync("/bin/sh", [at("macos/uninstall.sh"), ...args], {
			encoding: "utf8",
			env: { HOME: "/nonexistent" },
		});
		return answerOf(stdout)?.error;
	};
	assert.match(run("k3v9x2m4q8", "--other")!, /Usage/);
	assert.doesNotMatch(run("k3v9x2m4q8", "--known")!, /Usage/);
});
