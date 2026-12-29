// A computer that stops answering, and one whose clock is wrong (`computers.ts`), with a connection of the test's own:
// every file operation and every command is given up on in time, also by a connection that heeds nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { findSystem, installOn, uninstallOn } from "../computers.ts";
import { Unreachable, Unsure } from "../said-error.ts";

const SHORT = { ask: 40, file: 40, launcher: 40, tidy: 40 };
const FILES = new Map([["pi-app.exe", Buffer.from("MZ")]]);
const OK = { ok: true, value: undefined };
const never = () => new Promise<never>(() => {});

type Operation = "fileInfo" | "createDir" | "listDir" | "writeFile" | "exec" | "remove";

/** A computer whose `hangs` operation never answers; what was asked of it. */
function computer(platform: "windows" | "posix", hangs?: Operation, listed: () => readonly object[] = () => []) {
	const asked: [Operation, unknown][] = [];
	const answers: Record<
		Operation,
		(first: unknown, options?: { onOutput(text: string, context: unknown, info: object): void }) => object
	> = {
		fileInfo: () => OK,
		createDir: () => OK,
		listDir: () => ({ ok: true, value: listed() }),
		writeFile: () => OK,
		remove: () => OK,
		exec: (_command, options) => {
			options?.onOutput('Darwin\n15.1\n{"ok":true}\n', context, { stream: "stdout" });
			return { ok: true, value: { exitCode: 0 } };
		},
	};
	const env = Object.fromEntries(
		(Object.keys(answers) as Operation[]).map((name) => [
			name,
			async (first: unknown, second: never) => {
				asked.push([name, first]);
				return name === hangs ? never() : answers[name](first, second);
			},
		]),
	);
	const host = { env, platform, home: "/Users/me", uploads: "C:\\Users\\me\\AppData\\Local\\pi\\uploads" };
	return { host: host as unknown as MachineHost, asked };
}

describe("a computer that stops answering", () => {
	for (const hangs of ["createDir", "listDir", "writeFile"] as const)
		it(`is given up on in ${hangs}, and says so`, async () => {
			const { host } = computer("windows", hangs);
			await assert.rejects(installOn(host, "windows", FILES, "", context, SHORT), /stopped answering/);
		});

	it("is given up on while its launcher runs: nobody knows how far that got", async () => {
		// The answer to a command may be a few seconds late, which this waits out.
		const { host } = computer("windows", "exec");
		await assert.rejects(installOn(host, "windows", FILES, "", context, SHORT), Unsure);
	});

	it("is given up on while it is tidied, which fails nothing", async () => {
		const { host } = computer("windows", "remove");
		await installOn(host, "windows", FILES, "", context, SHORT);
		await uninstallOn(host, "windows", FILES, "k3v9x2m4q8", context, SHORT);
	});

	it("is given up on when it is asked what it runs", async () => {
		await assert.rejects(findSystem(computer("posix", "exec").host, context, SHORT), /stopped answering/);
	});
});

describe("a computer that can't be reached", () => {
	/** A computer whose `fails` operation fails with `message`, and whose small question is answered or not. */
	const failing = (fails: Operation, message: string, { code = "unknown", answers = false } = {}) => {
		const made = computer("windows");
		const env = made.host.env as unknown as Record<string, unknown>;
		const failed = async () => ({ ok: false, error: Object.assign(new Error(message), { code }) });
		env[fails] = failed;
		if (!answers) env.fileInfo = failed;
		return made.host;
	};
	const put = (host: MachineHost) => installOn(host, "windows", FILES, "", context, SHORT);
	const WORDS = [
		"radius: refused (unreachable)",
		"radius: refused (machineOffline)",
		"radius: machineOffline: Radius answered 503",
		"radius: the server's relay can't be reached: connect ENOENT",
		"ssh: connect to host 10.0.0.9 port 22: No route to host",
		"ssh: connect to host box port 22: Connection timed out",
		"pi-env did not answer within 30 s",
	];

	for (const words of WORDS)
		it(`is told by "${words}", at every step, though it answers again by then`, async () => {
			for (const step of ["createDir", "writeFile", "exec"] as const)
				await assert.rejects(put(failing(step, words, { answers: true })), Unreachable, step);
		});

	it("is found by asking again, whatever the words are", async () => {
		for (const step of ["createDir", "writeFile"] as const)
			await assert.rejects(put(failing(step, "a carrier pigeon got lost")), Unreachable, step);
		await assert.rejects(put(failing("exec", "a pigeon", { code: "spawn_error" })), Unreachable);
	});

	it("is not blamed for what it answers, nor for a launcher nobody heard back from", async () => {
		const full = await put(failing("writeFile", "ENOSPC: no space left on device", { answers: true })).catch(
			(e) => e,
		);
		assert.ok(!(full instanceof Unreachable));
		assert.match(full.message, /no space left/);
		await assert.rejects(put(failing("createDir", "EACCES", { code: "permission_denied" })), /EACCES/);
		await assert.rejects(put(failing("exec", "The connection through Radius closed")), Unsure);
	});

	it("is not taken for on because it was once", async () => {
		await assert.rejects(
			findSystem(failing("listDir", "radius: refused (unreachable)"), context, SHORT),
			Unreachable,
		);
	});

	it("that answers and has no shell is no Mac, as a phone", async () => {
		const { host } = computer("posix");
		const env = host.env as unknown as Record<string, unknown>;
		env.exec = async () => ({ ok: false, error: Object.assign(new Error("no such file"), { code: "spawn_error" }) });
		assert.deepEqual(await findSystem(host, context, SHORT), { kind: "none" });
	});
});

describe("what installs left behind", () => {
	const HOUR = 60 * 60_000;
	for (const [name, now] of [
		["years behind", 1_000_000_000],
		["years ahead", Date.now() * 2],
	] as const)
		it(`goes by the computer's own clock, ${name}; never the folder of the install itself`, async () => {
			let own = "";
			const entry = (name: string, mtimeMs: number) => ({ name, path: `at:${name}`, mtimeMs });
			const { host, asked } = computer("windows", undefined, () => {
				own = String(asked.find(([operation]) => operation === "createDir")![1])
					.split("\\")
					.at(-1)!;
				return [entry("old", now - 2 * HOUR), entry(own, now), entry("another's", now - HOUR / 2)];
			});
			await installOn(host, "windows", FILES, "", context, SHORT);
			const removed = asked.filter(([operation]) => operation === "remove").map(([, path]) => String(path));
			assert.equal(removed.length, 2);
			assert.equal(removed[0], "at:old");
			assert.ok(removed[1]!.endsWith(`\\${own}`), "its own goes at the end alone");
		});

	it("stays when the install's own folder isn't among it: nothing tells its age then", async () => {
		const { host, asked } = computer("windows", undefined, () => [{ name: "old", path: "at:old", mtimeMs: 0 }]);
		await installOn(host, "windows", FILES, "", context, SHORT);
		assert.ok(!asked.some(([operation, path]) => operation === "remove" && path === "at:old"));
	});
});
