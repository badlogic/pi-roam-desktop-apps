// What the Install as app sheet was asked for. A rail's menu item is no component, so this passes it on to the page's
// hold, which draws the sheet: one per page and plugin generation, made in the page facet.

import type { Target } from "@earendil-works/pi-roam/v1/web";
import { isWorthWindow, type Pages } from "./worth-window.ts";

/** What should become an app. */
export type Asked = {
	readonly target: Extract<Target, { readonly kind: "workspace" | "thing" }>;
	/** The thing in view beside the chat, where the target is a session. */
	readonly inView?: string;
};

/** The one thing asked for now. */
export class InstallAsks {
	#asked: Asked | undefined;
	readonly #listeners = new Set<() => void>();
	#pages: Pages;

	/** The kinds on the page, told by the page's hold: what decides on a menu's item is no component either. */
	readonly knows = (pages: Pages): void => {
		this.#pages = pages;
	};

	/** Whether a thing of `kind` is offered. */
	readonly offers = (kind: string): boolean => isWorthWindow(this.#pages, kind);

	/** Asks for `asked`; `undefined` closes the sheet. A property: components keep it. */
	readonly ask = (asked: Asked | undefined): void => {
		this.#asked = asked;
		for (const changed of this.#listeners) changed();
	};

	readonly now = (): Asked | undefined => this.#asked;

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};
}
