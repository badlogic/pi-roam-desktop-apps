// What an app on Android opens: its window in a frame, signed in as its browser is, else by the app's own sign-in.
//
// A frame, because the app's addresses have to stay below its own scope, or Chrome shows its bar: Pi's page writes its
// own addresses, and in a window of its own takes itself for Pi's installed app and writes that one's.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SIGN_IN_PREFIX } from "@earendil-works/pi-roam/v1/server/sign-in";
import { WindowApp } from "./contract.ts";
import { PHONE_TEXTS } from "./messages.ts";
import { type AppId, PHONE_PATH } from "./own.ts";
import { PHONE_STORAGE, phoneHtml } from "./phone-page.ts";
import { DESKTOP_APP } from "./sign-in.ts";

/** Below it the apps on Android, each at its id: an app's own scope. */
export const PHONE_SHELL_PATH = `${PHONE_PATH}/app`;

/** The page of app `app`; what it shows is in its address (`open`), as a browser signed in as its person needs no more. */
export function phoneShell(nonce: string, app: AppId): string {
	return phoneHtml(
		nonce,
		`<main id="says" hidden><h1 id="title" role="status"></h1><p id="text"></p><button id="again" type="button" hidden></button></main>`,
		`const texts = ${JSON.stringify(PHONE_TEXTS)};
const language = navigator.language.startsWith("de") ? "de" : "en";
const t = texts[language];
document.documentElement.lang = language;
const app = ${JSON.stringify(app)}, storage = ${JSON.stringify(SIGN_IN_STORAGE)}, last = "last";
const by = (id) => document.getElementById(id);
const say = (title, text, isAgain) => {
	by("says").hidden = false;
	by("title").textContent = title;
	by("text").textContent = text;
	by("again").hidden = !isAgain;
};
by("again").textContent = t.tryAgain;
by("again").onclick = () => location.reload();
/** The address \`at\` when it is a window's of this Pi. */
const windowAt = (at) => {
	const url = at && URL.canParse(at, location.origin) ? new URL(at, location.origin) : undefined;
	const isWindow = url?.origin === location.origin && /^\\/(?:at\\/)?w\\//.test(url.pathname) && url.searchParams.get("app") === ${JSON.stringify(WindowApp)};
	return isWindow ? url.pathname + url.search : undefined;
};
const ALLOW = "microphone; camera; clipboard-read; clipboard-write; fullscreen; geolocation; web-share; autoplay";
const show = () => {
	const open = windowAt(new URLSearchParams(location.search).get("open"));
	if (!open) return say(t.used, t.usedText);
	const { at, steps } = JSON.parse(sessionStorage.getItem(last) ?? "{}");
	if (performance.getEntriesByType("navigation")[0]?.type !== "reload" || !windowAt(at)) return frameAt(open);
	// A reload makes the frame anew where it was, and leaves the old one's steps in the history, where Back would do
	// nothing: they are gone over first. Nothing tells when that is done.
	if (!steps) return frameAt(at);
	history.go(-steps);
	setTimeout(() => frameAt(at), 100);
};
const frameAt = (at) => {
	const frame = Object.assign(document.createElement("iframe"), { allow: ALLOW, src: at });
	document.body.replaceChildren(frame);
	addEventListener("pagehide", () => {
		try {
			const inside = frame.contentWindow;
			sessionStorage.setItem(last, JSON.stringify({ at: windowAt(inside.location.href) ?? at, steps: inside.navigation?.currentEntry?.index ?? 0 }));
		} catch {}
	});
	frame.addEventListener("load", () => {
		// The window's title is the app's name in the list of what runs.
		const inside = frame.contentDocument;
		if (!inside) return;
		const named = () => { if (inside.title) document.title = frame.title = inside.title; };
		new MutationObserver(named).observe(inside.head, { childList: true, subtree: true, characterData: true });
		named();
		frame.contentWindow.focus();
	});
};
const kept = () => { try { return JSON.parse(localStorage.getItem(${JSON.stringify(PHONE_STORAGE)})) ?? {}; } catch { return {}; } };
const keep = (value) => {
	const all = kept();
	if (value) all[app] = value; else delete all[app];
	localStorage.setItem(${JSON.stringify(PHONE_STORAGE)}, JSON.stringify(all));
};
const post = (path, body, bearer) => fetch(path, {
	method: "POST",
	headers: { "content-type": "application/json", ...(bearer && { authorization: "Bearer " + bearer }) },
	body: JSON.stringify(body),
});
/** The app's first start with a sign-in of its own. */
const signIn = async (start) => {
	const response = await post(${JSON.stringify(`${SIGN_IN_PREFIX}${DESKTOP_APP}/`)}, { token: start });
	if (response.status >= 500) throw new Error();
	const { token } = await response.json().catch(() => ({}));
	if (!token) return say(t.signedOut, t.signedOutOwn);
	keep({ token });
	localStorage.setItem(storage, token);
	location.reload();
};
const all = kept(), own = all[app], now = localStorage.getItem(storage);
const isApps = Object.values(all).some(({ token }) => token && token === now);
if (now && (!own || !isApps)) {
	// The person's own sign-in in this browser comes first: with it the app needs none, and gives up what it has.
	if (own) {
		keep();
		void post(${JSON.stringify(`${PHONE_PATH}/shared`)}, { app }, now).catch(() => {});
	}
	show();
} else if (!own) say(t.signedOut, t.signedOutText);
else if (own.token) {
	localStorage.setItem(storage, own.token);
	show();
} else void signIn(own.start).catch(() => say(t.failed, "", true));`,
	);
}
