// The computers' connections. On the one that plays Windows, `C:` is its folder and `\` parts a path, as the plugin
// under test writes them. Files in its folder make a connection fail: `offline` (it can't be reached), `cut` (it ends
// when a launcher runs), `full` (no file can be written), `hangs` (nothing is answered while it is there),
// `gone` (it went away after the connection was made: every step says what is in the file), `nosh` (a phone: no /bin/sh).

import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineGone, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { Computer, testPlugin } from "./contract.ts";

/** Kept past a restart of the server, as this process is. */
const kept = globalThis as { testComputers?: Map<string, { plays: string; home: string }> };
kept.testComputers ??= new Map();
const inputs = kept.testComputers;

export default defineFacet((host) => {
	thingServer(host, Computer, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		making: async ({ thing, input }) => void inputs.set(thing, input),
		deleted: (machine, ctx) => machineGone(machine, ctx),
	});
	contribute(host, testPlugin.id("host"), (self) => {
		self.contribute(MachineHosts, {
			kind: Computer.name,
			connect: async (machine) => {
				const { plays, home } = inputs.get(machine)!;
				if (existsSync(join(home, "offline"))) throw new Error("no route to host");
				return { host: await computer(plays, home), close: () => {} };
			},
		});
	});
});

const failure = (code: string, message: string) => Object.assign(new Error(message), { code });

async function computer(plays: string, home: string) {
	const isWindows = plays === "windows";
	const bin = join(home, "bin");
	await mkdir(bin, { recursive: true });
	const says = plays.startsWith("macos") ? "Darwin" : "Linux";
	await writeFile(join(bin, "uname"), `#!/bin/sh\necho ${says}\n`, { mode: 0o755 });
	await writeFile(join(bin, "sw_vers"), `#!/bin/sh\necho ${plays.split("-")[1]}.4\n`, { mode: 0o755 });
	const real = new NodeExecutionEnv({ cwd: "/" });
	const here = (path: unknown) =>
		isWindows && typeof path === "string" && path.startsWith("C:\\")
			? join(home, path.slice(3).replaceAll("\\", "/"))
			: path;
	const env = new Proxy(real, {
		get(target, key) {
			const member = Reflect.get(target, key, target);
			if (typeof member !== "function") return member;
			const gone = join(home, "gone");
			if (existsSync(gone))
				return async () => ({ ok: false, error: failure("unknown", readFileSync(gone, "utf8")) });
			const answering = async () => {
				while (existsSync(join(home, "hangs"))) await new Promise((resolve) => setTimeout(resolve, 10));
			};
			if (key === "exec") {
				return async (command: readonly string[], options: object, context: never) => {
					await answering();
					if (existsSync(join(home, "nosh"))) return { ok: false, error: failure("spawn_error", "No such file") };
					if (existsSync(join(home, "leaves")) && command.some((part) => /\.(exe|sh)$/.test(part))) {
						await writeFile(gone, readFileSync(join(home, "leaves")));
						return { ok: false, error: failure("unknown", readFileSync(gone, "utf8")) };
					}
					const [program, ...rest] = command.map(here) as string[];
					const isLauncher = /\.(exe|sh)$/.test(program!) || rest.some((arg) => arg.endsWith(".sh"));
					if (isLauncher && existsSync(join(home, "cut"))) {
						return { ok: false, error: Object.assign(new Error("the connection ended"), { code: "unknown" }) };
					}
					if (program!.endsWith(".exe")) await chmod(program!, 0o755);
					const variables = { PI_APPS_HOME: home, PATH: `${bin}:${process.env.PATH}` };
					return target.exec([program!, ...rest], { ...options, env: variables }, context);
				};
			}
			if (key === "writeFile" && existsSync(join(home, "full"))) {
				return async () => ({ ok: false, error: new Error("no space left on device") });
			}
			return async (...args: unknown[]) => {
				await answering();
				return member.apply(target, args.map(here));
			};
		},
	});
	return {
		env,
		home,
		hidden: [],
		platform: isWindows ? "windows" : "posix",
		uploads: isWindows ? "C:\\Users\\Ann\\AppData\\Local\\pi\\uploads" : join(home, "uploads"),
		fetch: (input: never, init: never) => fetch(input, init),
	} as never;
}
