// Install as app: the command for what the page shows, the one sheet it and the menus of the coding rail and of a tab
// open, and a row in Pi 1.12, which has no menu of a tab.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	type Command,
	DownloadIcon,
	RowList,
	type Target,
	useCommand,
	useLocate,
	useMessages,
	usePageView,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { ThingPages, targetKey } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { Asked, InstallAsks } from "./asked.ts";
import { WindowApp } from "./contract.ts";
import { InstallSheet } from "./install-sheet.tsx";
import { messages } from "./messages.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { isWorthWindow } from "./worth-window.ts";

/** Install as app, in the command menu. */
export const InstallCommand: Command = {
	id: desktopAppsPlugin.id("install"),
	title: messages.message("install"),
	icon: DownloadIcon,
};

/** The page's hold (see the file's head). */
export function InstallHold({ asks }: { readonly asks: InstallAsks }) {
	const shown = useShown();
	const asked = useSyncExternalStore(asks.subscribe, asks.now);
	const pages = useRegistry(ThingPages);
	useLayoutEffect(() => asks.knows(pages), [asks, pages]);
	useCommand(InstallCommand, shown === undefined ? undefined : () => asks.ask(shown));
	if (asked === undefined) return null;
	return <InstallSheet asked={asked} key={targetKey(asked.target)} onClose={() => asks.ask(undefined)} />;
}

/** The row in Pi 1.12, in a place's or a thing's Share and Settings; not in an installed app's own window. */
export function InstallRow({
	asks,
	workspace,
	thing,
}: {
	readonly asks: InstallAsks;
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
}) {
	const { t } = useMessages(messages);
	const page = usePageView();
	const target =
		thing === undefined ? { kind: "workspace" as const, workspace } : { kind: "thing" as const, workspace, thing };
	const isOffered = useOffered(target);
	if (!isOffered || (page.kind === "app" && page.app.id === WindowApp)) return null;
	return (
		<RowList>
			<ActionRow
				Icon={DownloadIcon}
				data={{ "data-desktop-apps-install": thing ?? workspace }}
				label={t("install")}
				onChoose={() => asks.ask({ target })}
			/>
		</RowList>
	);
}

/** Whether `target` is worth a window of its own: a place always, a thing by its kind. */
function useOffered(target: Target | undefined): boolean {
	const pages = useRegistry(ThingPages);
	const located = useLocate(target?.kind === "thing" ? target : undefined);
	if (target?.kind !== "thing") return true;
	return located.kind === "ready" && "kind" in located.row && isWorthWindow(pages, located.row.kind);
}

/** What the page shows that can become an app. */
function useShown(): Asked | undefined {
	const page = usePageView();
	const isOffered = useOffered(
		(page.kind === "app" || page.kind === "target") && page.target ? page.target : undefined,
	);
	if ((page.kind !== "app" && page.kind !== "target") || page.target === undefined) return undefined;
	const { target } = page;
	if (!isOffered || (target.kind !== "workspace" && target.kind !== "thing")) return undefined;
	if (page.kind === "app" && page.app.id === WindowApp) return undefined;
	// The coding app names the view in front beside a session's chat in its piece of the address (its apps.md).
	const [segment, thing] = page.kind === "app" ? page.piece : [];
	const isInSession = page.path.at(-1)?.kind === SessionWorkspace.name && target.kind === "workspace";
	return isInSession && segment === "~thing" && thing !== undefined ? { target, inView: thing } : { target };
}
