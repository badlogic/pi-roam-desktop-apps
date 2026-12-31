// The iPhone or iPad the page is on, and how an app's link opens so that it can be put on the home screen from there.

/** Whether the browser runs on an iPhone or iPad. An iPad says that it is a Mac. */
export function isIphone(): boolean {
	const { userAgent, maxTouchPoints } = navigator;
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Where link `url` leads on this iPhone. Only a browser there puts a page on the home screen: Pi opened from the home
 * screen itself hands it on to Safari, which takes no question.
 */
export function addressHere(url: string): string {
	const { standalone } = navigator as { readonly standalone?: boolean };
	return standalone === true ? url.replace(/^https:/, "x-safari-https:") : url;
}
