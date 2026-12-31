// What an app's window says when its sign-in ended: Pi's own page asks for a sign-in link there, which nobody with an app
// has. No plugin's page code runs signed out, so this is plain script in the page's head, for the window page alone. It
// covers the page once there is one, and leaves it as it is.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SIGN_IN_PREFIX } from "@earendil-works/pi-roam/v1/server/sign-in";
import { WindowApp } from "./contract.ts";
import { SIGNED_OUT_TEXTS } from "./messages.ts";
import { DESKTOP_APP } from "./sign-in.ts";

const STYLES = {
	page: {
		position: "fixed",
		inset: "0",
		zIndex: "2147483647",
		display: "grid",
		placeItems: "center",
		background: "var(--semantic-color-background-canvas)",
		color: "var(--semantic-color-text-primary)",
		font: "var(--semantic-typography-ui-primary)",
		overflow: "auto",
	},
	box: { boxSizing: "border-box", maxInlineSize: "28rem", padding: "1.5rem", textAlign: "center" },
	title: { margin: "0", font: "var(--semantic-typography-ui-label)" },
	text: { margin: "0.5rem 0 0", color: "var(--semantic-color-text-secondary)" },
};

/**
 * The first start of an app on an iPhone's home screen: its address is the window's with the start in the fragment, at
 * every start. It goes from the address at once; without a sign-in it is taken to the page that makes one of it.
 */
export const START_SCRIPT = `(() => {
	const start = /^#start=(.+)$/.exec(location.hash)?.[1];
	if (!start || new URLSearchParams(location.search).get("app") !== ${JSON.stringify(WindowApp)}) return;
	history.replaceState(history.state, "", location.pathname + location.search);
	if (localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null) return;
	document.documentElement.dataset.desktopAppsStarts = "";
	location.replace(${JSON.stringify(`${SIGN_IN_PREFIX}${DESKTOP_APP}/#`)} + start);
})();`;

export const SIGNED_OUT_SCRIPT = `(() => {
	if ("desktopAppsStarts" in document.documentElement.dataset) return;
	if (new URLSearchParams(location.search).get("app") !== ${JSON.stringify(WindowApp)}) return;
	const texts = ${JSON.stringify({ en: words("en"), de: words("de") })};
	const t = navigator.language.startsWith("de") ? texts.de : texts.en;
	const styles = ${JSON.stringify(STYLES)};
	const add = (parent, name, style, text) => {
		const element = document.createElement(name);
		// Set one by one: the page's rules for its content refuse styles written into it.
		Object.assign(element.style, style);
		if (text) element.textContent = text;
		parent.append(element);
		return element;
	};
	addEventListener("DOMContentLoaded", () => {
		const page = add(document.body, "div", styles.page);
		page.dataset.desktopAppsSignedOut = "";
		page.setAttribute("role", "alert");
		const box = add(page, "div", styles.box);
		add(box, "h1", styles.title, t.title);
		add(box, "p", styles.text, t.text);
		document.title = t.title;
	});
})();`;

function words(language: "en" | "de") {
	const { signedOut, signedOutText } = SIGNED_OUT_TEXTS[language];
	return { title: signedOut, text: signedOutText };
}
