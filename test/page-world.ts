// A Pi with the plugin in a browser: what the page tests share.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	type OpenedPage,
	openPage,
	owner,
	type PagePerson,
	type TestServer,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { COMPUTERS, HOST, hostsPlugin, makeHome, type World } from "./world.ts";

/** Where the page tests leave pictures, when it is named. */
const SHOTS = process.env.DESKTOP_APPS_SHOTS;

/** The size of a small app window. */
export const WINDOW: Viewport = { width: 460, height: 520, phone: false };

export type PageWorld = World & { readonly page: OpenedPage };

/** Opens a page on a Pi of its own with the plugin at `plugin`, signed in as `as` (its owner unless said). */
export async function pageWorld(
	plugin: string,
	viewport: Viewport,
	{
		colorScheme = "light",
		as = owner,
		hosts = [HOST],
	}: {
		readonly colorScheme?: "light" | "dark";
		readonly as?: (server: TestServer, ctx: typeof context) => Promise<PagePerson>;
		readonly hosts?: readonly string[];
	} = {},
): Promise<PageWorld> {
	const named = await hostsPlugin(hosts);
	const page = await openPage(
		{ plugins: [plugin, COMPUTERS, named], as: (server) => as(server, context), viewport, colorScheme },
		context,
	);
	const { server } = page;
	const { pi, home } = await makeHome(server);
	return { ...{ page, server, pi, home, me: page.as }, close: () => page.close(context) };
}

/** An expression: `selector` shows. */
export const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** An expression: the page's visible text has `text`. */
export const says = (text: string) => `document.body.innerText.includes(${JSON.stringify(text)})`;

/** Has the browser of `world` save what it downloads in `folder`. */
export async function saveTo({ page }: Pick<PageWorld, "page">, folder: string): Promise<void> {
	const { targetInfos } = (await page.browser.callBrowser("Target.getTargets")) as {
		readonly targetInfos: readonly { readonly url: string; readonly browserContextId: string }[];
	};
	const { browserContextId } = targetInfos.find(({ url }) => url.startsWith(page.origin))!;
	const to = { behavior: "allow", downloadPath: folder, browserContextId };
	await page.browser.callBrowser("Browser.setDownloadBehavior", to);
}

/** Leaves a picture of the page named `name`, at twice its pixels. */
export async function shot({ page }: PageWorld, name: string): Promise<void> {
	if (SHOTS === undefined) return;
	await mkdir(SHOTS, { recursive: true });
	const clip = await page.browser.evaluate<object>(
		"({ x: 0, y: 0, width: innerWidth, height: innerHeight, scale: 2 })",
	);
	const { data } = (await page.browser.call("Page.captureScreenshot", { format: "png", clip })) as {
		readonly data: string;
	};
	await writeFile(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
}
