// The phone the page is on, and how an app's link opens so that it can be put on the home screen from there.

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

/**
 * Where link `url` leads on this phone, and in which window. Only a browser puts a page on the home screen: Pi opened
 * from an iPhone's home screen hands it on to Safari, which takes no question. On Android no link leaves an app, but in a
 * new window of it Chrome has its menu, and with it Add to Home screen.
 */
export function addressHere(url: string): { readonly href: string; readonly target?: "_blank" } {
	if (!isApp()) return { href: url };
	if (phoneHere() === "ios") return { href: url.replace(/^https:/, "x-safari-https:") };
	return { href: url, target: "_blank" };
}
