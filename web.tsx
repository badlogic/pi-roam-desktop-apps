// The plugin on the page: the window an installed app opens, Install as app in the command menu and the menus of the
// coding rail and of a tab, and the person's list of apps in their settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, ComputerIcon, command, DownloadIcon, PluginTexts, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { type SharePartProps, ShareParts } from "@earendil-works/pi-roam/v1/web/things";
import { APPS_SECTION, AppsSection } from "./apps-section.tsx";
import { InstallAsks } from "./asked.ts";
import { WindowApp } from "./contract.ts";
import { InstallCommand, InstallHold, InstallRow } from "./install-hold.tsx";
import { messages } from "./messages.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { TabMenuActions } from "./tab-menu.ts";
import { WindowGuard } from "./window-guard.tsx";
import { SETTINGS, WindowView, windowRoute } from "./window-view.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, [
		{
			locale: "de",
			plugins: {
				[desktopAppsPlugin.name]: {
					title: "Desktop-Apps",
					description:
						"Installiert ein Widget, ein Board, ein Dokument, eine Sitzung oder einen ganzen Ort deines Pi als App auf " +
						"einem Windows-PC, Mac oder Handy: eigenes Symbol, eigenes Fenster, sonst nichts von Pi.",
				},
			},
		},
	]);
	appView(self, {
		id: WindowApp,
		title: messages.message("app"),
		icon: ComputerIcon,
		component: WindowView,
		route: windowRoute,
		settingsPiece: SETTINGS,
		listed: false,
		chrome: "app",
	});
	pageHold(self, WindowGuard);
	command(self, InstallCommand);
	const asks = new InstallAsks();
	pageHold(self, function InstallAsApp() {
		return <InstallHold asks={asks} />;
	});
	// Without a tab's menu, in Pi 1.12, a phone has no other way to a thing in a session than a row above who has access.
	if (TabMenuActions === undefined)
		self.contribute(ShareParts, [
			{
				slot: "share",
				part: desktopAppsPlugin.id("install-row"),
				order: 5,
				component: function InstallHere(props: SharePartProps) {
					return <InstallRow asks={asks} {...props} />;
				},
			},
		]);
	else
		self.contribute(TabMenuActions, [
			{
				id: desktopAppsPlugin.id("install"),
				title: messages.message("install"),
				order: 75,
				icon: DownloadIcon,
				appliesTo: ({ target, thingKind }) =>
					target !== undefined && (target.kind === "workspace" || asks.offers(thingKind ?? "")),
				// As in the rail: the menu and every sheet with it close once this answered.
				run: async ({ target }) => {
					if (target !== undefined) setTimeout(() => asks.ask({ target }));
				},
			},
		]);
	self.contribute(CodingRailActions, [
		{
			id: desktopAppsPlugin.id("install"),
			title: messages.message("install"),
			order: 75,
			icon: DownloadIcon,
			appliesTo: (row) =>
				row.kind === "thing" ? row.letIn && asks.offers(row.thingKind) : row.presence.kind === "present",
			run: async (row) => {
				const { workspace } = row;
				const target =
					row.kind === "thing"
						? { kind: "thing" as const, workspace, thing: row.thing }
						: { kind: "workspace" as const, workspace };
				// The menu closes once this answered, and with it every sheet above its own: ours opens after that.
				setTimeout(() => asks.ask({ target }));
			},
		},
	]);
	preferenceSection(self, {
		name: APPS_SECTION,
		title: messages.message("settings"),
		icon: ComputerIcon,
		component: AppsSection,
	});
});
