// Who else gets at a computer's files (`computer-users.ts`), on a real server: everyone the machine rule, a shared
// folder or a session's agents let in, and nobody else. One server; every case has a place and people of its own.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { ComputerUsersOf } from "../computer-users.ts";
import { BY, giveRole, makeComputer, makeHome, pluginCopy, type World, world } from "./world.ts";

let w: World;
let plugin: string;

before(async () => {
	plugin = await pluginCopy();
	w = await world(plugin);
});
after(async () => {
	const { errors } = w.server;
	await w.close();
	await rm(plugin, { recursive: true, force: true });
	assert.deepEqual(errors, []);
});

const ask = (machine: MachineId, of: PersonId = w.me.person, folder = "/apps/Pi Apps") =>
	w.server.host.root(
		async (ctx) => (await ctx.get(ComputerUsersOf, {})).ask({ machine, person: of, folders: [folder] }, ctx),
		context,
	);

async function othersOn(machine: MachineId, of?: PersonId, folder?: string): Promise<readonly PersonId[]> {
	const users = await ask(machine, of, folder);
	assert.equal(users.kind, "known");
	return users.kind === "known" ? users.others : [];
}

/** A place of its own with a computer in it. */
async function place(plays: "windows" | "macos-15" = "windows") {
	const { home } = await makeHome(w.server);
	const { machine, folder } = await makeComputer(w, home, "PC", plays);
	return { home, machine, folder };
}

const session = (workspace: WorkspaceId, name = "Chat") =>
	w.server.host.root(async (ctx) => {
		const args = { workspace, name, input: {}, by: BY };
		return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
	}, context);

describe("others who get at a computer", () => {
	it("are none in a Pi of one person, whose own agents do", async () => {
		const { machine } = await place();
		assert.deepEqual(await ask(machine), { kind: "known", others: [], agents: true });
	});

	it("are an Editor of its place, and the owner for anyone else", async () => {
		const { home, machine } = await place();
		const ann = await person(w.server, { name: "Ann", in: [home], role: "editor" }, context);
		assert.deepEqual(await othersOn(machine), [ann.person]);
		assert.deepEqual(await othersOn(machine, ann.person), [w.me.person]);
	});

	it("are an Editor of a place below it alone, but nobody of a place beside it", async () => {
		const { home, machine } = await place();
		const beside = await makeHome(w.server);
		const chat = await session(home);
		const ann = await person(w.server, { name: "Ann", in: [chat], role: "editor" }, context);
		await person(w.server, { name: "Ben", in: [beside.home], role: "admin" }, context);
		assert.deepEqual(await othersOn(machine), [ann.person]);
	});

	it("are a Participant once there is a session whose agents work there, not before; never a Viewer", async () => {
		const { home, machine } = await place();
		const ann = await person(w.server, { name: "Ann", in: [home], role: "participant" }, context);
		await person(w.server, { name: "Vera", in: [home], role: "viewer" }, context);
		assert.deepEqual(await othersOn(machine), []);
		await session(home);
		assert.deepEqual(await othersOn(machine), [ann.person]);
	});

	it("are nobody any more once their role is gone", async () => {
		const { home, machine } = await place();
		const ann = await person(w.server, { name: "Ann", in: [home], role: "editor" }, context);
		await giveRole({ ...w, home }, ann, "none", home);
		assert.deepEqual(await othersOn(machine), []);
	});

	it("are a Viewer where a session works in a folder the apps are in", async () => {
		const { home, machine, folder } = await place("macos-15");
		const vera = await person(w.server, { name: "Vera", in: [home], role: "viewer" }, context);
		await w.server.host.root(async (ctx) => {
			const input = { location: { kind: "folder", location: { machine, folder } } };
			await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{ workspace: home, name: "At work", input, by: BY } as never,
				ctx,
			);
		}, context);
		assert.deepEqual(await othersOn(machine, undefined, `${folder}/Library/Pi Apps`), [vera.person]);
		assert.deepEqual(await othersOn(machine, undefined, "/elsewhere/Pi Apps"), []);
	});
});

it("takes a Pi with many places and people in stride", async () => {
	const { home, machine } = await place();
	for (let at = 0; at < 150; at++) await session(home, `Chat ${at}`);
	for (let at = 0; at < 10; at++) await person(w.server, { name: `P${at}`, in: [home], role: "viewer" }, context);
	const before = performance.now();
	assert.equal((await ask(machine)).kind, "known");
	console.log(`150 sessions, 10 more people: ${Math.round(performance.now() - before)} ms`);
});
