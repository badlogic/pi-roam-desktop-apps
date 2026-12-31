// The address an installed app opens: the Pi's own host name. A relay's never: a sign-in made by a link counts there only
// as the identity the relay names. Without a host name only the Pi's own computer can open it, on loopback.

import { invalid } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

/** Where the Pi answers, and where the asking page came in. */
export type PiAddresses = {
	/** The origin the page's connection was admitted at; none for a call that came over no connection. */
	readonly admitted: string | undefined;
	/** The host names the Pi answers on besides loopback. */
	readonly hosts: ReadonlySet<string>;
	/** Its public host name's origin. */
	readonly hosted: string | undefined;
};

/** The Pi's origin other computers reach: the one the page is at when it is the Pi's own, else its public host name's. */
export function hostOrigin({ admitted, hosts, hosted }: PiAddresses): string | undefined {
	const page = admitted === undefined ? undefined : new URL(admitted);
	return page?.protocol === "https:" && hosts.has(page.host) ? page.origin : hosted;
}

/** The origin of an app on a computer; `ownPort`: the Pi's port, when the computer is the one it runs on. */
export function appOrigin(addresses: PiAddresses, ownPort: number | undefined): string {
	const host = hostOrigin(addresses);
	if (host !== undefined) return host;
	if (ownPort !== undefined) return `http://127.0.0.1:${ownPort}`;
	throw invalid("args", "desktop-apps: this Pi has no address of its own that another computer reaches", {
		message: messages.message("noAddress"),
	});
}
