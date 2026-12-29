// The plugin on the page: the window an installed app opens, Install as app in the title bar, the command menu and the
// coding rail's menus, and the person's list of apps in their settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, ComputerIcon, command, DownloadIcon, PluginTexts, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { APPS_SECTION, AppsSection } from "./apps-section.tsx";
import { InstallAsks } from "./asked.ts";
import { WindowApp } from "./contract.ts";
import { InstallCommand, InstallHold } from "./install-hold.tsx";
import { messages } from "./messages.ts";
import { desktopAppsPlugin } from "./plugin.ts";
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
						"einem Windows-PC oder Mac: eigenes Symbol, eigenes Fenster, sonst nichts von Pi.",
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
	self.contribute(CodingRailActions, [
		{
			id: desktopAppsPlugin.id("install"),
			title: messages.message("install"),
			order: 75,
			icon: DownloadIcon,
			appliesTo: (row) => (row.kind === "thing" ? row.letIn : row.presence.kind === "present"),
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
