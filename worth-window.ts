// Which things get Install as app: those with something to open. A kind says so itself where it registers on the page: a
// thing of one without a view opens its Settings alone, and `configuration` means that it shapes how others work (a
// machine, an MCP server, a model provider, a set of tools).

import type { Registry } from "@earendil-works/pi-roam/v1";
import { isConfiguration, type ThingPages } from "@earendil-works/pi-roam/v1/web/kit";

/** The kinds as the page knows them; `undefined` while they load. */
export type Pages = (typeof ThingPages extends Registry<infer _, infer V> ? V : never) | undefined;

/** Whether a thing of `kind` is worth a window of its own. */
export function isWorthWindow(pages: Pages, kind: string): boolean {
	const page = pages?.get(kind)?.value;
	return page !== undefined && page.views.length > 0 && !isConfiguration(page);
}
