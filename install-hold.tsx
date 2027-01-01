// Install as app where a place or a thing shows: the command for what the page shows, the row in its Settings and its
// Share, and the one sheet they and the coding rail's menus open.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	type Command,
	DownloadIcon,
	RowList,
	useCommand,
	useMessages,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { targetKey } from "@earendil-works/pi-roam/v1/web/kit";
import { useSyncExternalStore } from "react";
import type { Asked, InstallAsks } from "./asked.ts";
import { WindowApp } from "./contract.ts";
import { InstallSheet } from "./install-sheet.tsx";
import { messages } from "./messages.ts";
import { desktopAppsPlugin } from "./plugin.ts";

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
	useCommand(InstallCommand, shown === undefined ? undefined : () => asks.ask(shown));
	if (asked === undefined) return null;
	return <InstallSheet asked={asked} key={targetKey(asked.target)} onClose={() => asks.ask(undefined)} />;
}

/** Install as app in a place's or a thing's Settings and in its Share; not in an installed app's own window. */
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
	if (page.kind === "app" && page.app.id === WindowApp) return null;
	const target =
		thing === undefined ? { kind: "workspace" as const, workspace } : { kind: "thing" as const, workspace, thing };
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

/** What the page shows that can become an app. */
function useShown(): Asked | undefined {
	const page = usePageView();
	if ((page.kind !== "app" && page.kind !== "target") || page.target === undefined) return undefined;
	const { target } = page;
	if (target.kind !== "workspace" && target.kind !== "thing") return undefined;
	if (page.kind === "app" && page.app.id === WindowApp) return undefined;
	// The coding app names the view in front beside a session's chat in its piece of the address (its apps.md).
	const [segment, thing] = page.kind === "app" ? page.piece : [];
	const isInSession = page.path.at(-1)?.kind === SessionWorkspace.name && target.kind === "workspace";
	return isInSession && segment === "~thing" && thing !== undefined ? { target, inView: thing } : { target };
}
