// The files an app is installed from and removed with, for the launcher of its system.

import { appJson } from "./app-file.ts";
import type { Files } from "./computers.ts";
import { windowPath } from "./contract.ts";
import { icnsFile, icoFile } from "./icon-files.ts";
import { macFile, macLauncher, windowsLauncher } from "./launchers.ts";
import { macFiles } from "./mac-files.ts";
import type { AppSystem } from "./own.ts";
import type { IconPictures } from "./png.ts";
import { startAddress } from "./sign-in.ts";
import type { StoredApp } from "./store.ts";
import { targetOf } from "./targets.ts";

/** The files a launcher installs app `row` from, which opens the Pi at `origin`. */
export async function installer(
	row: StoredApp,
	origin: string,
	pictures: IconPictures,
	secret: string,
): Promise<Files> {
	const { app: id, name, system } = row;
	const url = `${origin}${windowPath(targetOf(row))}`;
	const start = startAddress(origin, id, secret);
	if (system === "windows") {
		return new Map([
			["pi-app.exe", await windowsLauncher()],
			["icon.ico", icoFile(pictures)],
			["app.json", appJson({ id, name, url, start })],
		]);
	}
	const template = Buffer.from(await macFile("Info.plist.template")).toString();
	const files = macFiles({
		...{ id, name, template, start },
		launcher: await macLauncher(),
		icns: icnsFile(pictures),
		json: appJson({ id, name, url }),
	});
	return new Map([...files, ["install.sh", await macFile("install.sh")]]);
}

/** The files a launcher removes an app with. */
export async function uninstaller(system: AppSystem): Promise<Files> {
	return system === "windows"
		? new Map([["pi-app.exe", await windowsLauncher()]])
		: new Map([["uninstall.sh", await macFile("uninstall.sh")]]);
}
