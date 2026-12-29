// The launchers the plugin ships (`launcher/`): each built one checked against the hash its build noted.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { messages } from "./messages.ts";
import { refused } from "./said-error.ts";

/** The Windows launcher. */
export const windowsLauncher = () => built("pi-app.exe");

/** The Mac launcher, for both kinds of processor. */
export const macLauncher = () => built("pi-app-macos");

/** The Mac's own files: the scripts that install and remove an app, and what an app's values are filled into. */
export const macFile = (name: "install.sh" | "uninstall.sh" | "Info.plist.template" | "download.sh.template") =>
	shipped(`launcher/macos/${name}`);

async function built(name: string): Promise<Uint8Array> {
	const bytes = await shipped(`launcher/bin/${name}`);
	const sums = Buffer.from(await shipped("launcher/bin/SHA256SUMS")).toString();
	const listed = sums.split(/\r?\n/).find((line) => line.slice(64).replace(/^ [ *]/, "") === name);
	const hash = createHash("sha256").update(bytes).digest("hex");
	if (listed?.slice(0, 64).toLowerCase() !== hash) {
		throw refused(`${name} is not the file its build made (SHA-256 ${hash})`, messages.message("launcherDamaged"));
	}
	return bytes;
}

async function shipped(path: string): Promise<Uint8Array> {
	try {
		return await readFile(pluginFile(path));
	} catch (error) {
		throw refused(`${path} is missing: ${String(error)}`, messages.message("launcherMissing"));
	}
}
