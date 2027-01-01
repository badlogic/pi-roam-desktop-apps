// Install as app in the menu of a tab, for the thing or place the tab shows. The registry of a tab's menu items is newer
// than Pi Roam 1.12.0: by the namespace its name is just missing there, where an import by name would fail the build and
// a registry named here would be reported as nobody's.

import type { MessageData } from "@earendil-works/pi-roam/v1";
import * as layout from "@earendil-works/pi-roam/v1/web/layout";
import type { ComponentType } from "react";
import type { Asked } from "./asked.ts";
import type { desktopAppsPlugin } from "./plugin.ts";

/** What a tab shows: a part (Files, a terminal) has no target. */
type TabShows = { readonly kind: "thing" | "workspace" | "part"; readonly target: Asked["target"] | undefined };

/** An item of a tab's menu, what is used of it. */
export type TabMenuAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly order: number;
	readonly icon: ComponentType;
	readonly appliesTo: (tab: TabShows) => boolean;
	readonly run: (tab: TabShows) => Promise<void>;
};

/** The registry, where this Pi has it. */
export const { TabMenuActions } = layout as {
	readonly TabMenuActions?: ReturnType<
		typeof desktopAppsPlugin.registry<readonly TabMenuAction[], readonly TabMenuAction[]>
	>;
};
