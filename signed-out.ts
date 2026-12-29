// What an app's window says when its sign-in ended: Pi's own page asks for a sign-in link there, which nobody with an app
// has. No plugin's page code runs signed out, so this is plain script in the page's head, for the window page alone. It
// covers the page once there is one, and leaves it as it is.

import { WindowApp } from "./contract.ts";
import { SIGNED_OUT_TEXTS } from "./messages.ts";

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

export const SIGNED_OUT_SCRIPT = `(() => {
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
