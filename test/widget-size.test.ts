// A widget in an app's window hears of its size after it has loaded, also when the browser itself never said it: one
// that measures once as it starts, at no size yet, stayed blank on a phone.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { frameSession } from "./frame-session.ts";
import { comes, pageWorld } from "./page-world.ts";
import { BY, pluginCopy } from "./world.ts";

const HTML = `<h1>x</h1><script>window.heard = []; addEventListener("load", () => addEventListener("resize", () => heard.push(innerHeight)));</script>`;
let plugin: string;
before(async () => {
	plugin = await pluginCopy();
});
after(() => rm(plugin, { recursive: true, force: true }));

it("tells a loaded widget its size once more, and leaves it at its full size", { timeout: 60_000 }, async () => {
	const w = await pageWorld(plugin, { width: 412, height: 839, phone: true });
	try {
		const { thing } = await w.server.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					WidgetKind,
					{ workspace: w.home, name: "Sized", input: { html: HTML }, by: BY },
					ctx,
				),
			context,
		);
		await w.page.open(`/at/w/${w.home}/t/${thing}?app=badlogic.desktop-apps.window`);
		const frame = await frameSession(w.page.browser);
		const hears = "window.heard?.length >= 2 && heard.at(-1) === heard.at(-2) + 1";
		assert.ok(await comes(frame, hears), "the widget hears of its size");
		const full = await w.page.browser.evaluate<number>(
			`document.querySelector("iframe[data-html-widgets-frame]").getBoundingClientRect().height`,
		);
		assert.equal(await frame.evaluate("innerHeight"), full);
		assert.equal(
			await w.page.browser.evaluate(
				`document.querySelector("iframe[data-html-widgets-frame]").style.marginBlockEnd`,
			),
			"",
		);
		frame.close();
	} finally {
		await w.close();
	}
});
