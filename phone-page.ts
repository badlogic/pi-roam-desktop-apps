// The page that puts an app on a phone's home screen: on Android with one press where the browser offers that, else by
// the steps of its menu. Plain script, as nobody need be signed in here: the phone's
// language is all that is known of the person.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { PHONE_TEXTS } from "./messages.ts";
import { PHONE_PATH } from "./own.ts";
import { PI_MOVED_MARK } from "./this-phone.ts";

/** Where a browser on Android keeps the sign-ins of the apps in it that have one of their own, by the app's id. */
export const PHONE_STORAGE = "badlogic.desktop-apps.phone";

/** How many seconds Chrome has to offer the install: it looks at the manifest and its pictures first. */
const OFFER_S = 6;

/** The page's part for Android. */
const ANDROID = `let prompt, app, isInstalled = false;
addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); prompt = event; offer(); });
addEventListener("appinstalled", () => { isInstalled = true; sessionStorage.setItem("installed", "1"); say(t.added, t.addedText); });
const offer = () => {
	if (!app || isInstalled) return;
	say(app.name, "", { go: [t.install, async () => {
		const shown = prompt;
		prompt = undefined;
		shown.prompt();
		if ((await shown.userChoice).outcome === "accepted") { if (!isInstalled) say(app.name, t.installing); }
		else location.reload();
	}] });
};
/** The same page in Chrome, for a browser that makes no apps. */
const inChrome = "intent:" + location.origin.slice(6) + path + "#" + token + "#Intent;scheme=https;package=com.android.chrome;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end";
/** Whether this Pi's own app on Android lives under /pwa. An older Pi answers any address with its page. */
const hasMoved = () => fetch("/pwa" + path + "/page.css").then(({ headers }) => headers.get("content-type")?.startsWith("text/css"), () => false);
const copies = (link) => [t.copyLink, () => navigator.clipboard.writeText(link).then(() => { by("go").textContent = t.copied; })];
const onAndroid = async () => {
	// A Pi app from before the move (\`isOldPiApp\`): its window has no bar, and nothing can be installed beside it.
	if (isApp && !isInPi && !(await caches.has(${JSON.stringify(PI_MOVED_MARK)}).catch(() => false))) {
		const o = t.oldPi;
		return await hasMoved()
			? say(o.title, o.text, { steps: [o.copy, o.remove, o.paste, o.addPi, o.installThere], go: copies(location.origin + "/") })
			: say(o.title, o.text, { steps: [o.copy, o.remove, o.paste, o.installHere, o.piAfter], go: copies(location.origin + path + "#" + token) });
	}
	// At the address of Pi's own app, in its window: nothing can be installed here, and Chrome's menu is in a new one alone.
	if (isInPi) return say(t.leaveApp, "", { go: [t.goOn, () => { open(path + "#" + token, "_blank", "noopener"); }] });
	const isSamsung = /SamsungBrowser/.test(agent);
	// A page inside another app, or a browser that offers no install: Firefox only makes a link to this very page.
	if (/; wv\\)/.test(agent) || !("onbeforeinstallprompt" in window)) return say(t.useChrome, t.useChromeText, { go: [t.openChrome, () => { location.href = inChrome; }] });
	app = JSON.parse(sessionStorage.getItem("app"));
	if (!app || (token && !app.key.startsWith(token))) {
		say(t.preparing);
		const now = localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)});
		let status;
		try {
			const response = await fetch(path + "/data", {
				method: "POST",
				headers: { "content-type": "application/json", ...(now && { authorization: "Bearer " + now }) },
				body: JSON.stringify({ token, system: "android" }),
			});
			({ status } = response);
			if (response.ok) app = { ...await response.json(), key: token };
			else if (status !== 403 && status !== 409) throw new Error();
		} catch {
			return say(t.failed, "", { go: [t.tryAgain, start] });
		}
		if (!app || status !== 200) return status === 409 ? say(t.otherPerson, t.otherPersonText) : say(t.used, t.usedText);
		if (app.start) {
			// This browser's own storage, which the app shares: it never lies in the manifest, which Google sees.
			const all = JSON.parse(localStorage.getItem(${JSON.stringify(PHONE_STORAGE)}) ?? "{}");
			localStorage.setItem(${JSON.stringify(PHONE_STORAGE)}, JSON.stringify({ ...all, [app.app]: { start: app.start } }));
			delete app.start;
		}
		sessionStorage.removeItem("installed");
		sessionStorage.setItem("app", JSON.stringify(app));
	}
	const colour = matchMedia("(prefers-color-scheme: dark)").matches ? "#1b1b1b" : "#fcfcfc";
	const own = location.origin + path + "/app/" + app.app + "/";
	add("manifest", "data:application/manifest+json," + encodeURIComponent(JSON.stringify({
		name: app.name, short_name: app.name, id: own, scope: own, start_url: own + "?open=" + encodeURIComponent(app.open),
		display: "standalone", background_color: colour, theme_color: colour,
		icons: [
			{ src: app.small, sizes: "256x256", type: "image/png", purpose: "any" },
			{ src: app.large, sizes: "512x512", type: "image/png", purpose: "any" },
			{ src: app.large, sizes: "512x512", type: "image/png", purpose: "maskable" },
		],
	})));
	document.title = app.name;
	by("icon").src = app.small;
	by("icon").hidden = false;
	if (prompt) return offer();
	say(app.name, t.looking);
	// In an app's window Chrome never offers it by itself: its menu does.
	if (!isApp) await new Promise((done) => { const at = setInterval(() => { if (prompt || ++waited > ${OFFER_S * 10}) { clearInterval(at); done(); } }, 100); let waited = 0; });
	if (prompt || isInstalled) return;
	// Offered again, it was not added after all; not offered, it is there.
	if (sessionStorage.getItem("installed")) return say(t.added, t.addedText);
	// A newer Pi app's own window: nothing is in the way there.
	if (isApp) return say(app.name, t.androidText, { steps: t.chromeSteps });
	// Nothing offered: most often Pi's own app on this phone covers this address still, as it did before its move.
	say(app.name, t.androidText, { steps: isSamsung ? t.samsungSteps : t.chromeSteps, note: await hasMoved() ? t.coveredMoved : t.covered });
};`;

/** The page; the app's key is in its fragment. */
export function phonePage(nonce: string): string {
	return phoneHtml(
		nonce,
		`<main>
<img id="icon" alt="" width="96" height="96" hidden>
<h1 id="title" role="status"></h1>
<p id="text"></p>
<ol id="steps" hidden></ol>
<button id="go" type="button" hidden></button>
<p id="note" hidden></p>
</main>`,
		`const texts = ${JSON.stringify(PHONE_TEXTS)};
const language = navigator.language.startsWith("de") ? "de" : "en";
const t = texts[language];
document.documentElement.lang = language;
const path = ${JSON.stringify(PHONE_PATH)};
const by = (id) => document.getElementById(id);
const agent = navigator.userAgent;
const isIphone = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
// "Desktop site" says Linux, but for the platform.
const isAndroid = /Android|Linux armv8/.test(agent + " " + navigator.platform);
const say = (title, text, { steps, go, note, isHigh = false } = {}) => {
	document.body.classList.toggle("high", isHigh);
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
const isApp = isAndroid && matchMedia("(display-mode: standalone)").matches;
const isInPi = isApp && location.pathname !== path;
// There the key stays in the address, for a window of its own or a browser. Pi's worker leads every load from there back
// to that app's addresses, so a browser's tab opened at one changes its address in place.
history.replaceState(null, "", isInPi ? "#" + token : path);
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
${ANDROID}
const start = async () => {
	// The link stays good: it asks for nothing here.
	if (!isIphone && !isAndroid) return say(t.phoneOnly, t.phoneOnlyText);
	if (isAndroid) return onAndroid();
	// In an app's window there is no Share, and Safari alone can add one: the key stays good for it.
	if (navigator.standalone) return say(t.leaveIphone, t.leaveIphoneText, { go: [t.openSafari, () => { location.href = "x-safari-" + location.origin + path + "#" + token; }] });
	say(t.preparing);
	let app;
	try {
		const response = await fetch(path + "/data", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ token, system: "ios" }),
		});
		if (response.ok) app = await response.json();
		else if (response.status !== 403) throw new Error();
	} catch {
		return say(t.failed, "", { go: [t.tryAgain, start] });
	}
	if (!app) return say(t.used, t.usedText);
	sessionStorage.setItem("token", app.start);
	describe(app);
	// Safari's Share sheet covers the page from 285 points down on the smallest iPhone: the steps end above it.
	say(app.name, t.iosText, { steps: t.iosSteps, note: t.iosNote, isHigh: true });
};
start();`,
	);
}

/** A page of a phone's, in the look of Pi's own. */
export function phoneHtml(nonce: string, body: string, script: string): string {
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
body.high { place-items: start; }
.high main { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--semantic-dimension-space-gap-small); align-items: center; padding-block-start: var(--semantic-dimension-space-gap-small); text-align: start; }
.high main > :not(img, h1) { grid-column: 1 / -1; }
.high img { inline-size: 2rem; block-size: 2rem; margin: 0; }
.high h1 { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.high p, .high ol { margin-block-start: var(--semantic-dimension-space-gap-x-small); }
.high li { padding-block: 0.125rem; }
/* On an iPad the sheet hangs at the right, on the smallest from 350 points on. */
@media (min-width: 40rem) { .high main { inline-size: 21rem; } }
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
