// Install as app in the menu of a tab, for the thing or place the tab shows. The registry of a tab's menu items came after
// Pi Roam 1.12.0, whose contracts this plugin is built with: it is named here as the page layout serves it since.

import { type MessageData, plugin } from "@earendil-works/pi-roam/v1";
import * as web from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import type { Asked } from "./asked.ts";

/** What a tab shows: a part (Files, a terminal) has no target. */
type TabShows = {
	readonly kind: "thing" | "workspace" | "part";
	readonly target: Asked["target"] | undefined;
	readonly thingKind?: string;
};

/** An item of a tab's menu, what is used of it. */
export type TabMenuAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly order: number;
	readonly icon: ComponentType;
	readonly appliesTo: (tab: TabShows) => boolean;
	readonly run: (tab: TabShows) => Promise<void>;
};

/**
 * The registry, where this Pi has it. It came with `currentAddress`, which is the running Pi's whatever contracts this is
 * built with; on a Pi without them the registry would be reported as nobody's.
 */
export const TabMenuActions =
	"currentAddress" in web
		? plugin("pi.layout").registry<readonly TabMenuAction[], readonly TabMenuAction[]>("tab-menu-actions", {
				version: 1,
			})
		: undefined;
