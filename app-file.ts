// What a launcher reads (docs/design.md, "app.json" and "Windows"): an app's file, and a Windows download, which is the
// launcher with the app's file and icon behind it. Pure.

import { randomInt } from "node:crypto";
import type { Brand } from "@earendil-works/pi-roam/v1";
import { cleanName } from "./app-name.ts";

/** An app's id, the server's own. */
export type AppId = Brand<string, "badlogic.desktop-apps.app">;

/** An app id's form, as the launchers check it. */
export const APP_ID = /^[a-z0-9]{10,32}$/;

const DIGITS = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A new app's id: 82 random bits. */
export function newAppId(): AppId {
	return Array.from({ length: 16 }, () => DIGITS[randomInt(DIGITS.length)]).join("") as AppId;
}

/** What an app is, as its launcher gets it. */
export type AppFile = {
	readonly id: AppId;
	readonly name: string;
	/** What it opens. */
	readonly url: string;
	/** What it opens first: it signs in as the person who installed the app, once. A secret. */
	readonly start?: string;
};

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** `app` as an app.json; throws for one that breaks the launchers' rules, never saying `start`. */
export function appJson({ id, name, url, start }: AppFile): Uint8Array {
	if (!APP_ID.test(id)) throw new Error("desktop-apps: an app's id has 10 to 32 small letters and digits");
	if (name === "" || cleanName(name) !== name) throw new Error("desktop-apps: the app's name can't be used");
	const opens = new URL(url);
	if (opens.protocol !== "https:" && !(opens.protocol === "http:" && LOOPBACK.includes(opens.hostname))) {
		throw new Error("desktop-apps: an app opens an https address, or this computer's own");
	}
	if (start !== undefined && new URL(start).origin !== opens.origin) {
		throw new Error("desktop-apps: an app starts at the address it opens");
	}
	return Buffer.from(JSON.stringify({ v: 1, id, name, url, ...(start === undefined ? {} : { start }) }));
}

const MAGIC = "PIAPP001";

/** The launcher `exe` carrying the app `json` and its `ico`: one file that installs the app where it is opened. */
export function windowsDownload(exe: Uint8Array, json: Uint8Array, ico: Uint8Array): Uint8Array {
	const lengths = Buffer.alloc(8);
	lengths.writeUInt32LE(json.length, 0);
	lengths.writeUInt32LE(ico.length, 4);
	return Buffer.concat([exe, json, ico, lengths, Buffer.from(MAGIC, "latin1")]);
}
