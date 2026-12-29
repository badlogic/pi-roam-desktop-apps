// Install as app on every page that shows a place or a thing: the title bar's button and the command, and the one sheet
// they and the coding rail's menus open.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Command,
	DownloadIcon,
	useCommand,
	useMessages,
	useNarrowViewport,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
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
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const shown = useShown();
	const asked = useSyncExternalStore(asks.subscribe, asks.now);
	const open = shown === undefined ? undefined : () => asks.ask(shown);
	useCommand(InstallCommand, open);
	return (
		<>
			{open === undefined ? null : (
				<TitleBarItem id={desktopAppsPlugin.id("install-item")}>
					<Tooltip.Root disabled={narrow}>
						<Tooltip.Trigger
							render={<IconButton aria-label={t("install")} data-desktop-apps-install="" onClick={open} />}
						>
							<DownloadIcon />
						</Tooltip.Trigger>
						<Tooltip.Portal>
							<Tooltip.Positioner>
								<Tooltip.Popup>{t("install")}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					</Tooltip.Root>
				</TitleBarItem>
			)}
			{asked === undefined ? null : (
				<InstallSheet asked={asked} key={targetKey(asked.target)} onClose={() => asks.ask(undefined)} />
			)}
		</>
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
