// What other plugins may use: the window page, which shows one target alone, and its address.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { desktopAppsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** The page an installed app opens: the address's target alone, nothing of Pi around it. */
export const WindowApp = desktopAppsPlugin.app("window");

/** What an app shows: a place, or a thing as seen from one. */
export type AppTarget = { readonly workspace: WorkspaceId; readonly thing?: ThingId | undefined };

/** The window page's address of `target`, or of its Settings: its ids alone, whatever is above it. */
export function windowPath({ workspace, thing }: AppTarget, shows: "view" | "settings" = "view"): string {
	const of = thing === undefined ? "" : `/t/${encodeURIComponent(thing)}`;
	const piece = shows === "settings" ? `/-/${SETTINGS_PIECE}` : "";
	return `/at/w/${encodeURIComponent(workspace)}${of}${piece}?app=${WindowApp}`;
}

/** The window's own segment of the address for its target's Settings. */
export const SETTINGS_PIECE = "~settings";
