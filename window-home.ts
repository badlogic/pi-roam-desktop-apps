// What this page's window is about, kept over what it shows meanwhile.

import { plugin, type Target } from "@earendil-works/pi-roam/v1/web";
import type { AppTarget } from "./contract.ts";

/** The plugin's names on the page. */
const web = plugin("badlogic.desktop-apps");

/** The window's own target and its name; `null` on every other page of Pi. */
export const WindowHome = web.pageSlot<{ readonly target: Target; readonly name: string } | null>("window-home", {
	initial: null,
});

/** What an app of `target` shows: a person or a group is seen in a place, which it shows then. */
export function appTargetOf(target: Target): AppTarget {
	return { workspace: target.workspace, thing: target.kind === "thing" ? target.thing : undefined };
}
