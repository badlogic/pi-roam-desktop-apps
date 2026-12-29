// Installs a real widget on a real computer with the real launchers, over SSH, and takes it off again: a Pi of the test's
// own, nothing of a running one. Only where a computer is named:
//
//   DESKTOP_APPS_COMPUTER='{"host":"192.168.1.20","port":22,"user":"me","identityFile":"/home/me/.ssh/id"}' \
//   node --import @earendil-works/pi-roam/v1/testing/register --test test/real.test.ts
//
// The test's Pi has no address the computer reaches, so nothing is opened there: opening an app, its first sign-in and
// the downloads are tried by hand (scripts/real.md).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { type ExecutionEnv, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { SshHost } from "@earendil-works/pi-roam/v1/ssh";
import { BY, HOST, ICON, listed, mine, pluginCopy, sure, type World, world } from "./world.ts";

type Computer = { readonly host: string; readonly port: number; readonly user: string; readonly identityFile: string };

const computer = JSON.parse(process.env.DESKTOP_APPS_COMPUTER ?? "null") as Computer | null;
const only = { skip: computer === null ? "no DESKTOP_APPS_COMPUTER" : false, timeout: 300_000 };

let w: World | undefined;
let plugin: string;

before(async () => {
	if (computer === null) return;
	plugin = await pluginCopy(true);
	w = await world(plugin);
});
after(async () => {
	await w?.close();
	if (plugin !== undefined) await rm(plugin, { recursive: true, force: true });
});

/** The computer as an SSH host, its key trusted as it is now. */
async function connected(at: World, { host, port, user, identityFile }: Computer): Promise<MachineId> {
	const keys = execFileSync("ssh-keyscan", ["-p", String(port), "-T", "30", host], { encoding: "utf8" });
	const hostKeys = keys
		.split("\n")
		.flatMap((line) => (/^\S+ ((?:ssh|ecdsa)-\S+ \S+)$/.exec(line.trim()) ?? []).slice(1));
	const input = { address: { host, port, user }, hostKeys, signIn: { kind: "system" as const, identityFile } };
	const args = { workspace: at.home, name: "The computer", input, by: BY };
	const { thing } = await at.server.host.root(
		async (ctx) => makeThing(await ctx.get(Things, {}), SshHost, args, ctx),
		context,
	);
	return thing;
}

it("installs a widget, again under another name, and removes it", only, async () => {
	const at = w!;
	const machine = await connected(at, computer!);
	const widget = await at.server.host.root(async (ctx) => {
		const input = { html: "<h1>It works</h1>" };
		return (
			await makeThing(
				await ctx.get(Things, {}),
				WidgetKind,
				{ workspace: at.home, name: "Trial", input, by: BY },
				ctx,
			)
		).thing;
	}, context);
	const seen = await mine(at, at.me, (apps, ctx) => apps.computer({ workspace: at.home, machine }, ctx));
	assert.ok(seen.system === "windows" || seen.system === "macos", `it runs ${seen.system}`);
	const isWindows = seen.system === "windows";
	const keep = (await at.server.host.registry(MachineConnections, context)).value;
	const { env, home, uploads } = await at.server.host.root(
		async (ctx) => (await reachMachine(await ctx.get(Things, {}), keep, at.home, machine, ctx))!,
		context,
	);
	const local = isWindows ? await windowsFolder(env, "LocalApplicationData") : home;
	const name = 'Pi trial: "Müller" 家 🦊';
	const args = { workspace: at.home, thing: widget, name, icon: ICON, machine };
	const { app } = await sure((knowing) =>
		mine(at, at.me, (apps, ctx) => apps.install({ ...args, ...(knowing && { knowing }) }, ctx)),
	);
	const own = isWindows
		? [`${local}\\Pi Apps\\apps\\${app}\\app.json`, `${local}\\Pi Apps\\apps\\${app}\\icon.ico`]
		: [`${home}/Library/Application Support/Pi Apps/${app}/start`];
	const there = async (path: string) => {
		const found = await env.exists(path, context);
		return found.ok && found.value;
	};
	for (const path of own) assert.ok(await there(path), `${path} is there`);
	const kept = isWindows ? own[0]! : (await macBundle(env, home, app))!;
	const text = await env.readTextFile(isWindows ? kept : `${kept}/Contents/Resources/app.json`, context);
	assert.ok(text.ok);
	const json = JSON.parse(text.value) as { readonly name: string; readonly url: string };
	assert.equal(json.name, name);
	assert.equal(json.url, `https://${HOST}/at/w/${at.home}/t/${widget}?app=badlogic.desktop-apps.window`);

	const again = (knowing?: string) =>
		mine(at, at.me, (apps, ctx) => apps.renew({ app, ...(knowing && { knowing }) }, ctx));
	assert.equal((await sure(again)).kind, "installed");
	assert.deepEqual(await mine(at, at.me, (apps, ctx) => apps.remove({ app }, ctx)), { icon: "gone" });
	for (const path of own) assert.ok(!(await there(path)), `${path} is gone`);
	if (!isWindows) assert.equal(await macBundle(env, home, app), undefined);
	assert.deepEqual(await listed(at, at.me), []);
	const temporary = isWindows
		? `${uploads.replace(/[\\/][^\\/]+$/, "")}\\badlogic.desktop-apps`
		: `${home}/Library/Caches/badlogic.desktop-apps`;
	const left = await env.listDir(temporary, context);
	assert.deepEqual(left.ok ? left.value.map((entry) => entry.name) : [], [], "nothing is left of the installs");
});

async function windowsFolder(env: ExecutionEnv, folder: string): Promise<string> {
	return output(env, ["powershell.exe", "-NoProfile", "-Command", `[Environment]::GetFolderPath('${folder}')`]);
}

/** The bundle of app `app`, by its identifier: its name is the launcher's to choose. */
async function macBundle(env: ExecutionEnv, home: string, app: string): Promise<string | undefined> {
	const script =
		'grep -l "io.github.badlogic.pi-apps.$1" "$2/Applications/Pi Apps"/*/Contents/Info.plist 2>/dev/null || true';
	const plist = await output(env, ["/bin/sh", "-c", script, "sh", app, home]);
	return plist === "" ? undefined : plist.replace(/\/Contents\/Info\.plist$/, "");
}

async function output(env: ExecutionEnv, command: readonly string[]): Promise<string> {
	let out = "";
	const onOutput = (text: string) => {
		out += text;
	};
	const ran = await env.exec(command, { timeout: 60, onOutput }, context);
	assert.ok(ran.ok, String(ran.ok || ran.error));
	return out.trim();
}
