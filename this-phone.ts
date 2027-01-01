// The phone the page is on, and how an app's link opens so that it can be put on the home screen from there.

import { PHONE_PATH } from "./own.ts";

export type PhoneHere = "ios" | "android";

/** What the browser runs on, where that is a phone or a tablet. */
export function phoneHere(): PhoneHere | undefined {
	const { userAgent, platform, maxTouchPoints } = navigator;
	// An iPad says that it is a Mac.
	if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ios";
	// With "Desktop site" on, Chrome on Android says that it runs on Linux; its platform stays the phone's.
	return /Android|Linux armv8/.test(`${userAgent} ${platform}`) ? "android" : undefined;
}

/** Whether the page is an app on the home screen itself, as Pi can be. */
function isApp(): boolean {
	const { standalone } = navigator as { readonly standalone?: boolean };
	return standalone === true || matchMedia("(display-mode: standalone)").matches;
}

/** An empty cache Pi's worker makes once Pi's app has started under `/pwa/` in this browser (Pi's `sw.js`). */
export const PI_MOVED_MARK = "pi-roam-app-started";

/**
 * Whether the page is in the window of a Pi app on Android from before Pi's move to `/pwa/`. It covers every address of
 * the Pi, so nothing can be installed beside it, and it has no bar. Nothing the window says of itself tells the two
 * apart: the newer one's pages are under `/pwa/`, and those it opens in a window of its own come after its start there.
 */
export async function isOldPiApp(): Promise<boolean> {
	if (phoneHere() !== "android" || !isApp() || location.pathname.startsWith("/pwa/")) return false;
	return !(await caches.has(PI_MOVED_MARK).catch(() => false));
}

/** Whether this Pi's own app on Android lives under `/pwa/`. An older Pi answers any address with its page. */
export function hasMoved(): Promise<boolean> {
	return fetch(`/pwa${PHONE_PATH}/page.css`).then(
		({ headers }) => headers.get("content-type")?.startsWith("text/css") === true,
		() => false,
	);
}

/**
 * Where link `url` leads on this phone, and in which window. Only a browser puts a page on the home screen: Pi opened
 * from an iPhone's home screen hands it on to Safari, which takes no question. On Android no link leaves an app, but in a
 * new window of it Chrome has its menu, and with it Add to Home screen. Radius shows a Pi in a frame, which our page at
 * the Pi's own address may not stand in, and which leads nowhere but to a new tab.
 */
export function addressHere(url: string): { readonly href: string; readonly target?: "_blank" } {
	if (window.parent !== window) return { href: url, target: "_blank" };
	if (!isApp()) return { href: url };
	if (phoneHere() === "ios") return { href: url.replace(/^https:/, "x-safari-https:") };
	return { href: url, target: "_blank" };
}
