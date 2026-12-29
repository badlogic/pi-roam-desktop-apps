// Which address an app gets, by how the Pi is reached: a host name, only a relay, neither. Each Pi is a server of its own.
// This machine passes for a Mac here, so that the Pi's own computer is one apps install on.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	HOST,
	ICON,
	makeComputer,
	mine,
	pluginCopy,
	refusedWith,
	request,
	startOf,
	thisDevice,
	type World,
	world,
} from "./world.ts";

let plugin: string;
let folder: string;
let w: World;
const path = process.env.PATH;

before(async () => {
	plugin = await pluginCopy();
	folder = await mkdtemp(join(tmpdir(), "desktop-apps-this-mac-"));
	await mkdir(join(folder, "bin"));
	await writeFile(join(folder, "bin/uname"), "#!/bin/sh\necho Darwin\n");
	await writeFile(join(folder, "bin/sw_vers"), "#!/bin/sh\necho 15.4\n");
	for (const name of ["uname", "sw_vers"]) await chmod(join(folder, "bin", name), 0o755);
	process.env.PATH = `${join(folder, "bin")}:${path}`;
	process.env.PI_APPS_HOME = folder;
});
afterEach(async () => {
	const { errors } = w.server;
	await w.close();
	await rm(join(folder, "Pi Apps"), { recursive: true, force: true });
	assert.deepEqual(errors, []);
});
after(async () => {
	process.env.PATH = path;
	delete process.env.PI_APPS_HOME;
	for (const each of [plugin, folder]) await rm(each, { recursive: true, force: true });
});

const install = (machine: MachineId, host: string | undefined) =>
	mine(w, w.me, (apps, ctx) => apps.install({ workspace: w.home, name: "x", icon: ICON, machine }, ctx), host);
const download = (host: string | undefined) =>
	mine(
		w,
		w.me,
		(apps, ctx) => apps.download({ workspace: w.home, name: "x", icon: ICON, system: "macos" }, ctx),
		host,
	);
const reach = (host: string | undefined) => mine(w, w.me, (apps, ctx) => apps.reach({}, ctx), host);
const local = () => `127.0.0.1:${w.server.port}`;

async function startOnThisMac(app: string): Promise<string> {
	assert.deepEqual(await readdir(join(folder, "Pi Apps")), [app]);
	return readFile(join(folder, "Pi Apps", app, "start"), "utf8");
}

it("a Pi with no address of its own installs on its own computer alone, on loopback, and the app signs in there", async () => {
	w = await world(plugin, { hosts: [] });
	const start = await startOnThisMac((await install(await thisDevice(w.server), local())).app);
	assert.ok(
		start.startsWith(`http://127.0.0.1:${w.server.port}/_pi-roam/sign-in/desktop-app/#`),
		new URL(start).origin,
	);
	const answer = await request(w, "/_pi-roam/sign-in/desktop-app/", {
		body: { token: startOf(start).token },
		host: local(),
	});
	assert.equal(answer.status, 200);
	const { machine } = await makeComputer(w, w.home, "PC", "windows");
	await refusedWith(install(machine, local()), "noAddress");
	await refusedWith(download(local()), "noAddress");
	assert.deepEqual(await reach(local()), { others: false });
});

it("a Pi only a relay reaches says the same: a relay's address is never an app's", async () => {
	w = await world(plugin, { hosts: [], relay: true });
	const { machine } = await makeComputer(w, w.home, "PC", "windows");
	await refusedWith(install(machine, local()), "noAddress");
	await refusedWith(download(local()), "noAddress");
	assert.deepEqual(await reach(local()), { others: false });
});

it("a Pi with a host name gives that one, on its own computer and through a relay's page too", async () => {
	w = await world(plugin, { hosts: [HOST, "other.example.test"], relay: true });
	const start = await startOnThisMac((await install(await thisDevice(w.server), local())).app);
	assert.equal(new URL(start).origin, `https://${HOST}`);
	assert.match(JSON.stringify(await download(local())), new RegExp(`'https://${HOST}/`));
	assert.match(JSON.stringify(await download("other.example.test")), /'https:\/\/other\.example\.test\//);
	assert.deepEqual(await reach(local()), { others: true });
});
