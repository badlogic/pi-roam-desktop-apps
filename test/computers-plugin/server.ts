// The computers' connections. On the one that plays Windows, `C:` is its folder and `\` parts a path, as the plugin
// under test writes them. Files in its folder make a connection fail: `offline` (it can't be reached), `cut` (it ends
// when a launcher runs), `full` (no file can be written).

import { existsSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineGone, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { Computer, testPlugin } from "./contract.ts";

export default defineFacet((host) => {
	const inputs = new Map<string, { plays: string; home: string }>();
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
			if (key === "exec") {
				return async (command: readonly string[], options: object, context: never) => {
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
			return (...args: unknown[]) => member.apply(target, args.map(here));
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
