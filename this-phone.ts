// The phone the page is on, and how an app's link opens so that it can be put on the home screen from there.

export type PhoneHere = "ios" | "android";

/** What the browser runs on, where that is a phone or a tablet. */
export function phoneHere(): PhoneHere | undefined {
	const { userAgent, maxTouchPoints } = navigator;
	// An iPad says that it is a Mac.
	if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ios";
	return /Android/.test(userAgent) ? "android" : undefined;
}

/** Whether the page is an app on the home screen itself, as Pi can be. */
export function isHomeScreenApp(): boolean {
	const { standalone } = navigator as { readonly standalone?: boolean };
	return standalone === true || matchMedia("(display-mode: standalone)").matches;
}

/**
 * Where link `url` leads on this phone (`second`: at the Pi's other host name). On an iPhone only Safari puts a page on
 * the home screen, so an app there hands it on. In an app on Android every address of the app stays in its window,
 * without Chrome's menu: the other host name is none of the app's, and gets the menu. `undefined`: no way from here.
 */
export function addressHere(url: string, second: string | undefined): string | undefined {
	if (!isHomeScreenApp()) return url;
	if (phoneHere() === "ios") return url.replace(/^https:/, "x-safari-https:");
	return second;
}
