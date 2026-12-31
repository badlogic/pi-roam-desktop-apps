// The page that puts an app on an iPhone's home screen. Plain script, as nobody need be signed in here: the phone's
// language is all that is known of the person.

import { PHONE_TEXTS } from "./messages.ts";
import { PHONE_PATH } from "./own.ts";

/** The page; the app's key is in its fragment. */
export function phonePage(nonce: string): string {
	return html(
		nonce,
		`<main>
<img id="icon" alt="" width="96" height="96" hidden>
<h1 id="title" role="status"></h1>
<p id="text"></p>
<ol id="steps" hidden></ol>
<button id="again" type="button" hidden></button>
<p id="note" hidden></p>
</main>`,
		`const texts = ${JSON.stringify(PHONE_TEXTS)};
const language = navigator.language.startsWith("de") ? "de" : "en";
const t = texts[language];
document.documentElement.lang = language;
const path = ${JSON.stringify(PHONE_PATH)};
const by = (id) => document.getElementById(id);
const isIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const say = (title, text, { steps, isAgain, note } = {}) => {
	by("title").textContent = title;
	by("text").textContent = text ?? "";
	by("steps").replaceChildren(...(steps ?? []).map((step) => Object.assign(document.createElement("li"), { textContent: step })));
	by("steps").hidden = !steps;
	by("again").hidden = !isAgain;
	by("note").hidden = !note;
	by("note").textContent = note ?? "";
};
// Out of the address at once: a browser keeps its history. A reload of this tab finds it here.
const token = location.hash.slice(1) || sessionStorage.getItem("token") || "";
sessionStorage.setItem("token", token);
history.replaceState(null, "", path);
// The same page opened by another link: the browser changes the fragment alone.
addEventListener("hashchange", () => location.reload());
const add = (rel, href) => document.head.append(Object.assign(document.createElement("link"), { rel, href }));
/** What Safari takes the app from: its own name, icon and address, none of it Pi's. */
const describe = ({ app, name, start, open, small, large }) => {
	const colour = matchMedia("(prefers-color-scheme: dark)").matches ? "#1b1b1b" : "#fcfcfc";
	add("manifest", "data:application/manifest+json," + encodeURIComponent(JSON.stringify({
		name, short_name: name, id: location.origin + path + "/" + app,
		start_url: location.origin + open + "#start=" + start,
		scope: location.origin + "/",
		display: "standalone", background_color: colour, theme_color: colour,
		icons: [
			{ src: small, sizes: "256x256", type: "image/png" },
			{ src: large, sizes: "512x512", type: "image/png" },
		],
	})));
	// Without one the phone asks the Pi for its own.
	add("apple-touch-icon", small);
	document.title = name;
	by("icon").src = small;
	by("icon").hidden = false;
};
const start = async () => {
	// The link stays good: it asks for nothing here.
	if (!isIphone) return say(t.phoneOnly, t.phoneOnlyText);
	say(t.preparing);
	let status, app;
	try {
		const response = await fetch(path + "/data", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ token }),
		});
		({ status } = response);
		if (response.ok) app = await response.json();
		else if (status !== 403 && status !== 409) throw new Error();
	} catch {
		return say(t.failed, "", { isAgain: true });
	}
	if (!app) return status === 409 ? say(t.noAddress, t.noAddressText) : say(t.used, t.usedText);
	sessionStorage.setItem("token", app.start);
	describe(app);
	say(app.name, t.iosText, { steps: t.iosSteps, note: t.iosNote });
};
by("again").textContent = t.tryAgain;
by("again").onclick = start;
start();`,
	);
}

function html(nonce: string, body: string, script: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fcfcfc">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1b1b1b">
<title>Pi</title>
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="${PHONE_PATH}/page.css">
</head>
<body>
${body}
<script nonce="${nonce}">
${script}
</script>
</body>
</html>
`;
}

/** The page's look, in the tokens of Pi's own pages. */
export const PHONE_STYLES =
	Buffer.from(`:root { color-scheme: light dark; --semantic-font-family-ui: var(--primitive-font-family-sans-serif); }
html, body { margin: 0; block-size: 100%; }
body {
	display: grid;
	place-items: center;
	background: var(--semantic-color-background-canvas);
	color: var(--semantic-color-text-primary);
	font: var(--semantic-typography-ui-primary);
}
main { box-sizing: border-box; inline-size: min(100%, 24rem); padding: var(--semantic-dimension-space-gap-large); text-align: center; }
img { border-radius: 22%; margin-block-end: var(--semantic-dimension-space-gap-medium); }
h1 { margin: 0; font: var(--semantic-typography-ui-label); font-size: 1.25rem; overflow-wrap: anywhere; }
p { margin: var(--semantic-dimension-space-gap-small) 0 0; color: var(--semantic-color-text-secondary); }
ol { margin: var(--semantic-dimension-space-gap-medium) 0 0; padding-inline-start: 1.5rem; text-align: start; }
li { padding-block: var(--semantic-dimension-space-gap-x-small); }
[hidden] { display: none; }
button {
	margin-block-start: var(--semantic-dimension-space-gap-medium);
	min-block-size: 2.75rem;
	padding-inline: var(--semantic-dimension-space-gap-large);
	border: 0;
	border-radius: var(--semantic-dimension-radius-small);
	background: var(--semantic-color-background-fill-primary);
	color: var(--semantic-color-text-on-primary-fill);
	font: var(--semantic-typography-ui-primary);
	cursor: pointer;
}
`);
