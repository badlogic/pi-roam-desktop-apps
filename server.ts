// The plugin on the server: the installed apps, their one-time sign-in, what hands them out, and what their person asks.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { serveCleanup } from "./cleanup.ts";
import { serveComputerUsers } from "./computer-users.ts";
import { serveDownloads } from "./downloads.ts";
import { serveMine } from "./my-apps.ts";
import { servePhone } from "./phone.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { desktopAppProvider } from "./sign-in.ts";
import { SIGNED_OUT_SCRIPT, START_SCRIPT } from "./signed-out.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host, self) => {
	// By the facet itself, so it is there from the first call on: an object of its own may still be opening then, and
	// until Pi has the provider it doesn't know that an app's sign-in links no device.
	self.contribute(SignInProviders, desktopAppProvider);
	serveStore(host);
	serveComputerUsers(host);
	serveMine(host);
	serveDownloads(host);
	servePhone(host);
	serveCleanup(host);
	// A facet gives a registry one value, so these have an object each.
	contribute(host, desktopAppsPlugin.id("signed-out"), (own) => {
		own.contribute(PageHeadScripts, { source: SIGNED_OUT_SCRIPT, when: "signedOut" });
	});
	contribute(host, desktopAppsPlugin.id("start"), (own) => {
		own.contribute(PageHeadScripts, { source: START_SCRIPT, when: "always" });
	});
});
