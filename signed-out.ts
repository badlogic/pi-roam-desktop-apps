// What an app's window says and does before any plugin's page code runs, as plain script in the page's head, for the
// window page alone: an app on an iPhone starts by it, a signed-out one says so where Pi's own page asks for a sign-in
// link, which nobody with an app has, and one whose Pi is away says that where Pi's page would stay empty.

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

type Words = { readonly title: string; readonly text: string };

/** Defines `cover(name)`: it covers the page with what `words` say, in the browser's language, and answers the cover. */
const coverWith = (en: Words, de: Words) => `
	const t = navigator.language.startsWith("de") ? ${JSON.stringify(de)} : ${JSON.stringify(en)};
	const styles = ${JSON.stringify(STYLES)};
	const add = (parent, name, style, text) => {
		const element = document.createElement(name);
		// Set one by one: the page's rules for its content refuse styles written into it.
		Object.assign(element.style, style);
		if (text) element.textContent = text;
		parent.append(element);
		return element;
	};
	const cover = (name) => {
		const page = add(document.body, "div", styles.page);
		page.dataset[name] = "";
		page.setAttribute("role", "alert");
		const box = add(page, "div", styles.box);
		add(box, "h1", styles.title, t.title);
		add(box, "p", styles.text, t.text);
		return page;
	};`;

const IS_WINDOW = `new URLSearchParams(location.search).get("app") === ${JSON.stringify(WindowApp)}`;

/**
 * The first start of an app on an iPhone's home screen: its address is the window's with the start in the fragment, at
 * every start. It goes from the address at once; without a sign-in it is taken to the page that makes one of it.
 */
export const START_SCRIPT = `(() => {
	if (!(${IS_WINDOW})) return;
	if (navigator.standalone) {
		// An iPhone zooms in on a small field and never out again, which no app does.
		document.querySelector("meta[name=viewport]").content += ", maximum-scale=1";
		// It keeps an app white until the manifest its page names has come, however long the Pi takes, and asks for it as
		// the link is read. The app has one of its own from when it was added, so Pi's is refused before it is asked for.
		const policy = document.createElement("meta");
		policy.httpEquiv = "Content-Security-Policy";
		policy.content = "manifest-src 'none'";
		document.head.append(policy);
	}
	const start = /^#start=(.+)$/.exec(location.hash)?.[1];
	if (start) {
		history.replaceState(history.state, "", location.pathname + location.search);
		if (localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) === null) {
			document.documentElement.dataset.desktopAppsStarts = "";
			location.replace(${JSON.stringify(`${SIGN_IN_PREFIX}${DESKTOP_APP}/#`)} + start);
			return;
		}
	}
	${coverWith(away("en"), away("de"))}
	// The page itself is kept on the phone, so it starts without the Pi, and goes on by itself once that answers.
	const isThere = () => document.querySelector("[data-desktop-apps-window], [data-desktop-apps-cover], [data-desktop-apps-signed-out]") !== null;
	let shown;
	const look = async () => {
		const isAway = !isThere() && !(await fetch("/_chord/web/base", { cache: "no-store", signal: AbortSignal.timeout(4000) }).then(() => true, () => false));
		if (isThere()) return shown?.remove();
		if (isAway) shown ??= cover("desktopAppsAway");
		setTimeout(look, 1000);
	};
	setTimeout(look, 1500);
})();`;

/** What a signed-out window says; it is told of no sign-in, so it runs where the page has none. */
export const SIGNED_OUT_SCRIPT = `(() => {
	if (!(${IS_WINDOW}) || "desktopAppsStarts" in document.documentElement.dataset) return;
	${coverWith(signedOut("en"), signedOut("de"))}
	addEventListener("DOMContentLoaded", () => {
		cover("desktopAppsSignedOut");
		document.title = t.title;
	});
})();`;

function signedOut(language: "en" | "de"): Words {
	const { signedOut, signedOutText } = SIGNED_OUT_TEXTS[language];
	return { title: signedOut, text: signedOutText };
}

function away(language: "en" | "de"): Words {
	const { away, awayText } = SIGNED_OUT_TEXTS[language];
	return { title: away, text: awayText };
}
