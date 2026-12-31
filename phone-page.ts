// The two pages a phone sees of an app before its window: the one that puts it on the home screen (`phonePage`), and what
// an app on Android opens, which shows the window in a frame (`phoneShell`). Plain script, as nobody need be signed in
// here: the phone's language is all that is known of the person.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SIGN_IN_PREFIX } from "@earendil-works/pi-roam/v1/server/sign-in";
import { WindowApp } from "./contract.ts";
import { PHONE_TEXTS, SIGNED_OUT_TEXTS } from "./messages.ts";
import { type AppId, PHONE_PATH } from "./own.ts";
import { DESKTOP_APP } from "./sign-in.ts";

/** Where a browser keeps the sign-ins of the apps it installed: each app's own, by its id, and the starts not used yet. */
export const PHONE_STORAGE = "badlogic.desktop-apps.phone";

const SHARED = (texts: object) => `const texts = ${JSON.stringify(texts)};
const language = navigator.language.startsWith("de") ? "de" : "en";
const t = texts[language];
document.documentElement.lang = language;
const by = (id) => document.getElementById(id);
const post = (path, body, bearer) => fetch(path, {
	method: "POST",
	headers: { "content-type": "application/json", ...(bearer ? { authorization: "Bearer " + bearer } : {}) },
	body: JSON.stringify(body),
});
const kept = () => { try { return JSON.parse(localStorage.getItem(${JSON.stringify(PHONE_STORAGE)})) ?? {}; } catch { return {}; } };
const keep = (app, value) => {
	const all = kept();
	if (value) all[app] = value; else delete all[app];
	localStorage.setItem(${JSON.stringify(PHONE_STORAGE)}, JSON.stringify(all));
};`;

/** The page that puts an app on the home screen; the app's key is in its fragment. */
export function phonePage(nonce: string): string {
	return html(
		nonce,
		`<main>
<img id="icon" alt="" width="96" height="96" hidden>
<h1 id="title" role="status"></h1>
<p id="text"></p>
<ol id="steps" hidden></ol>
<button id="go" type="button" hidden></button>
<p id="note" hidden></p>
</main>`,
		`${SHARED(PHONE_TEXTS)}
const path = ${JSON.stringify(PHONE_PATH)};
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(navigator.userAgent);
const isInApp = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const say = (title, text, { steps, go, note } = {}) => {
	by("title").textContent = title;
	by("text").textContent = text ?? "";
	by("steps").replaceChildren(...(steps ?? []).map((step) => Object.assign(document.createElement("li"), { textContent: step })));
	by("steps").hidden = !steps;
	by("go").hidden = !go;
	if (go) { by("go").textContent = go[0]; by("go").onclick = go[1]; }
	by("note").hidden = !note;
	by("note").textContent = note ?? "";
};
// Out of the address at once: a browser keeps its history. A reload of this tab finds it here.
const token = location.hash.slice(1) || sessionStorage.getItem("token") || "";
sessionStorage.setItem("token", token);
history.replaceState(null, "", path);
let prompt, isHere = false;
addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); prompt = event; offer(); });
addEventListener("appinstalled", () => { isHere = true; say(t.added, t.addedText); });
const add = (rel, href, more) => document.head.append(Object.assign(document.createElement("link"), { rel, href }, more));
let app;
const offer = () => {
	if (!app || isHere) return;
	say(app.name, t.androidText, { go: [t.install, () => { prompt.prompt(); }] });
};
const later = (ms) => new Promise((done) => setTimeout(done, ms));
const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
/** The first of this Pi's other host names that answers here, and proves that it is this Pi: it gets the start. */
const elsewhere = async () => {
	const secret = await sha(app.start.slice(app.start.indexOf(".") + 1));
	for (const origin of app.others) {
		const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
		const answer = await fetch(origin + path + "/here?app=" + app.app + "&nonce=" + nonce, { signal: AbortSignal.timeout(5000) })
			.then((response) => response.json(), () => ({}));
		if (answer.proof === await sha(nonce + "." + secret)) return origin;
	}
};
const manifest = () => {
	const isDark = matchMedia("(prefers-color-scheme: dark)").matches;
	const colour = isDark ? "#1b1b1b" : "#fcfcfc";
	const own = location.origin + path + "/app/" + app.app;
	add("manifest", "data:application/manifest+json," + encodeURIComponent(JSON.stringify({
		name: app.name, short_name: app.name, id: own,
		// An iPhone opens the window itself, signed in by its start; Android an address of the app's own.
		start_url: isIos ? location.origin + app.open + "#start=" + app.start : own,
		scope: isIos ? location.origin + "/" : own,
		display: "standalone", background_color: colour, theme_color: colour,
		icons: [
			{ src: app.small, sizes: "256x256", type: "image/png", purpose: "any" },
			{ src: app.large, sizes: "512x512", type: "image/png", purpose: "any" },
			{ src: app.large, sizes: "512x512", type: "image/png", purpose: "maskable" },
		],
	})));
	// Without one an iPhone takes the Pi's own.
	add("apple-touch-icon", app.small);
};
const start = async () => {
	if (!isIos && !isAndroid) return say(t.phoneOnly, t.phoneOnlyText);
	say(t.preparing);
	let response;
	try {
		response = await post(path + "/data", { token, system: isIos ? "ios" : "android" });
		if (response.ok) app = await response.json();
		else if (response.status !== 403 && response.status !== 409) throw new Error();
	} catch {
		return say(t.failed, "", { go: [t.tryAgain, start] });
	}
	if (!app) return response.status === 409 ? say(t.noAddress, t.noAddressText) : say(t.used, t.usedText);
	sessionStorage.setItem("token", app.start);
	document.title = app.name;
	by("icon").src = app.small;
	by("icon").hidden = false;
	manifest();
	if (isIos) return say(app.name, t.iosText, { steps: t.iosSteps, note: t.iosNote });
	// Chrome's own storage: the app finds it there. It never leaves this browser in the manifest, which Google sees.
	keep(app.app, { start: app.start });
	if (prompt) return offer();
	if (isInApp) return say(app.name, t.inAppText, { steps: t.inAppSteps });
	say(app.name, t.looking);
	for (let waited = 0; waited < 5000 && !prompt; waited += 100) await later(100);
	if (prompt || isHere) return;
	// Chrome offers nothing where an installed app has this address already, as Pi's own does.
	const origin = await elsewhere();
	if (prompt || isHere) return;
	if (origin) { keep(app.app); location.replace(origin + path + "#" + app.start); return; }
	say(app.name, t.takenText, { steps: t.takenSteps, note: t.takenNote });
};
start();`,
	);
}

/** What app `app` on Android opens: its window in a frame, signed in as the app or as its browser is. */
export function phoneShell(nonce: string, app: AppId): string {
	const signIn = `${SIGN_IN_PREFIX}${DESKTOP_APP}/`;
	return html(
		nonce,
		`<main id="says" hidden><h1 id="title" role="status"></h1><p id="text"></p><button id="again" type="button" hidden></button></main>`,
		`${SHARED({
			en: { ...SIGNED_OUT_TEXTS.en, ...PHONE_TEXTS.en },
			de: { ...SIGNED_OUT_TEXTS.de, ...PHONE_TEXTS.de },
		})}
const app = ${JSON.stringify(app)}, storage = ${JSON.stringify(SIGN_IN_STORAGE)}, last = "at";
const say = (title, text, again) => {
	by("says").hidden = false;
	by("title").textContent = title;
	by("text").textContent = text ?? "";
	by("again").hidden = !again;
};
by("again").textContent = t.tryAgain;
by("again").onclick = () => location.reload();
const isWindow = (url) => /^\\/(?:at\\/)?w\\//.test(url.pathname) && url.searchParams.get("app") === ${JSON.stringify(WindowApp)};
const show = (open, name) => {
	if (name) document.title = name;
	const frame = document.createElement("iframe");
	// Where it was when this page was reloaded; a new start of the app begins at its own thing.
	frame.src = sessionStorage.getItem(last) ?? open;
	frame.title = name ?? "";
	frame.allow = "microphone; camera; clipboard-read; clipboard-write; fullscreen; geolocation; web-share; autoplay";
	document.body.replaceChildren(frame);
	addEventListener("pagehide", () => {
		try { const at = new URL(frame.contentWindow.location.href); if (isWindow(at)) sessionStorage.setItem(last, at.pathname + at.search); } catch {}
	});
	frame.addEventListener("load", () => {
		// The window's title is the app's name in the list of what runs.
		const inside = frame.contentDocument;
		if (!inside) return;
		const named = () => { if (inside.title) document.title = inside.title; };
		new MutationObserver(named).observe(inside.head, { childList: true, subtree: true, characterData: true });
		named();
		frame.contentWindow.focus();
	});
};
const run = async () => {
	const all = kept(), own = all[app] ?? {};
	const now = localStorage.getItem(storage);
	const isOurs = Object.values(all).some(({ token }) => token && token === now);
	// The person's own sign-in in this browser comes first: no second one is needed.
	if (now && !isOurs) {
		const response = await post(${JSON.stringify(`${PHONE_PATH}/open`)}, { app }, now);
		if (response.status >= 500) throw new Error();
		const { open, name, state } = await response.json().catch(() => ({}));
		if (open) return show(open, name);
		if (state === "removed") return say(t.removedHere, t.removedHereText);
		if (state === "other") return say(t.otherPerson, t.otherPersonText);
	}
	const token = own.start ?? app + ".-";
	const response = await post(${JSON.stringify(signIn)}, { token }, own.token);
	if (response.status >= 500) throw new Error();
	const { open, token: made } = await response.json().catch(() => ({}));
	if (made) keep(app, { token: made });
	if (!open) {
		const { state } = await post(${JSON.stringify(`${PHONE_PATH}/open`)}, { app }).then((answer) => answer.json());
		return state === "removed" ? say(t.removedHere, t.removedHereText) : say(t.signedOut, t.signedOutPhone);
	}
	localStorage.setItem(storage, made ?? own.token);
	show(open);
};
run().catch(() => say(t.failed, "", true));`,
	);
}

function html(nonce: string, body: string, script: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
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

/** The pages' look, in the tokens of Pi's own pages. */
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
iframe { display: block; inline-size: 100%; block-size: 100%; border: 0; background: var(--semantic-color-background-canvas); }
`);
