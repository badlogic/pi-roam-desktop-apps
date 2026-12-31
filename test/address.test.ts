// Which address an app gets, by how the Pi is reached: a host name, only a relay, neither. Each Pi is a server of its own.
// This machine passes for a Mac here, so that the Pi's own computer is one apps install on.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { HandedOut } from "../own.ts";
import {
	browserOf,
	HOST,
	ICON,
	makeComputer,
	mine,
	type NamedWorld,
	pluginCopy,
	refusedWith,
	request,
	startIn,
	startOf,
	sure,
	thisDevice,
	world,
} from "./world.ts";

let plugin: string;
let folder: string;
let w: NamedWorld;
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
	sure((knowing) =>
		mine(
			w,
			w.me,
			(apps, ctx) =>
				apps.install({ workspace: w.home, name: "x", icon: ICON, machine, ...(knowing && { knowing }) }, ctx),
			host,
		),
	);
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

it("a host name that changed is in all that is made from then on; one that is gone in nothing, and it says so", async () => {
	w = await world(plugin, { hosts: [HOST] });
	const { machine, folder } = await makeComputer(w, w.home, "PC", "windows");
	const { app } = await install(machine, local());
	const args = { workspace: w.home, name: "x", icon: ICON };
	const handOut = (system: "macos" | "windows") =>
		mine(w, w.me, (apps, ctx) => apps.download({ ...args, system }, ctx), local());
	const [first, second, exe] = [await handOut("macos"), await handOut("macos"), await handOut("windows")];
	const fetched = async (handed: HandedOut) => {
		if (handed.kind === "windows") {
			const token = await browserOf(w, w.me);
			return request(w, `/x/badlogic.desktop-apps/windows/${handed.app}`, { token, host: local() });
		}
		assert.ok(handed.kind === "macos");
		return request(w, new URL(/'([^']+)'/.exec(handed.command)![1]!).pathname, { host: local() });
	};
	const renew = () =>
		sure((knowing) => mine(w, w.me, (apps, ctx) => apps.renew({ app, ...(knowing && { knowing }) }, ctx), local()));
	const appJson = async () => JSON.parse(await readFile(join(folder, "Pi Apps/apps", app, "app.json"), "utf8"));
	assert.equal(new URL((await appJson()).url).host, HOST);

	w = await w.renamed(["new.example.test"]);
	const script = await (await fetched(first)).text();
	const start = /'([\w+/=]+)' \| base64 -d > "\$folder\/start"/.exec(script)![1]!;
	assert.equal(new URL(Buffer.from(start, "base64").toString()).host, "new.example.test");
	assert.ok(!Buffer.from(await (await fetched(exe)).arrayBuffer()).includes(HOST));
	await renew();
	assert.deepEqual(
		[(await appJson()).url, (await appJson()).start].map((url) => new URL(url).host),
		["new.example.test", "new.example.test"],
	);

	w = await w.renamed([]);
	assert.match(await (await fetched(second)).text(), /no address of its own/);
	assert.equal((await fetched(exe)).status, 409);
	await refusedWith(renew(), "noAddress");
	w = await w.renamed([HOST]);
	assert.ok(startIn(await (await fetched(second)).text()), "none of it used the command up");
});
