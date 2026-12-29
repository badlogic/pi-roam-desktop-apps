// What a Mac gets: the files install.sh takes, and the script that brings them to one that is not connected. Pure.

/** The files `install.sh` takes in its folder, by name. */
export type MacFiles = ReadonlyMap<string, Uint8Array>;

/** What the app's bundle is made of; `template` is the Mac launcher's Info.plist. */
export function macFiles(parts: {
	readonly id: string;
	readonly name: string;
	readonly template: string;
	readonly launcher: Uint8Array;
	readonly icns: Uint8Array;
	/** The app's file, which never holds its start. */
	readonly json: Uint8Array;
	readonly start: string;
}): MacFiles {
	return new Map<string, Uint8Array>([
		["pi-app", parts.launcher],
		["Info.plist", Buffer.from(infoPlist(parts.template, parts.id, parts.name))],
		["app.icns", parts.icns],
		["app.json", parts.json],
		["start", Buffer.from(parts.start)],
	]);
}

/** `template` with the app's id and name in it. */
export function infoPlist(template: string, id: string, name: string): string {
	const values: Record<string, string> = { id, name };
	return template.replace(/\{\{(id|name)\}\}/g, (_all, key: string) => xml(values[key]!));
}

function xml(text: string): string {
	return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * The script the Mac command runs: the Mac launcher's `template` with every file in it as base64, so no name or address
 * reaches the shell.
 */
export function downloadScript(template: string, files: MacFiles): string {
	return template.replace(/\{\{([\w.-]+)\}\}/g, (_all, name: string) => {
		const file = files.get(name);
		if (file === undefined) throw new Error(`desktop-apps: the Mac's script asks for ${name}, which is not known`);
		return Buffer.from(file).toString("base64");
	});
}

/** The script a command gets whose link was used or ran out: it says so. */
export const USED_SCRIPT = `#!/bin/sh
case \${LC_ALL:-\${LC_MESSAGES:-\${LANG:-}}} in
de*) echo "Dieser Befehl wurde schon benutzt oder ist abgelaufen. Hol dir im Pi einen neuen." >&2 ;;
*) echo "This command was used already or ran out. Get a new one in your Pi." >&2 ;;
esac
exit 1
`;
