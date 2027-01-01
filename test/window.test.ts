// The page an installed app opens, in a browser: full pages, as what is tested is what of Pi is around it, how it starts
// signed in as nobody, and what it says when it can't show its target.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, afterEach, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NO_TIME, SIGN_IN_STORAGE, type ThingId } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Browser, DESKTOP, person, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { newAppId } from "../app-file.ts";
import { newLink, startAddress } from "../sign-in.ts";
import { AppsStore } from "../store.ts";
import { type PageWorld, pageWorld, says, shot, shown, WINDOW } from "./page-world.ts";
import { BY, giveRole, listed, makeComputer, makeDocument, pluginCopy } from "./world.ts";

let w: PageWorld;
let plugin: string;

before(async () => {
	plugin = await pluginCopy();
});
afterEach(async () => {
	const { errors } = w.page.browser;
	await w.close();
	assert.deepEqual(errors, []);
});
after(() => rm(plugin, { recursive: true, force: true }));

const WINDOW_APP = "badlogic.desktop-apps.window";
const windowOf = (workspace: string, thing?: string) =>
	`/at/w/${workspace}${thing === undefined ? "" : `/t/${thing}`}?app=${WINDOW_APP}`;

/** An expression: nothing of Pi is around the page. */
const BARE = `document.querySelector("[data-title-bar], [data-corner-button], [data-coding-rail]") === null`;
/** An expression: whatever Pi draws around a page it can't show is covered. */
const COVERED = `document.elementFromPoint(20, 20).closest("[data-desktop-apps-cover]") !== null`;
const TITLE = "document.title";

const makeWidget = (name: string, html: string): Promise<ThingId> =>
	w.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					WidgetKind,
					{ workspace: w.home, name, input: { html }, by: BY },
					ctx,
				)
			).thing,
		context,
	);

async function opened(viewport: Viewport, options?: Parameters<typeof pageWorld>[2]) {
	w = await pageWorld(plugin, viewport, options);
	return w.page.browser;
}

/** Clicks a link as Pi's own parts write them, in the page. */
const followed = (b: Browser, href: string) =>
	b.evaluate(`(() => {
		const link = document.createElement("a");
		link.href = ${JSON.stringify(href)};
		link.textContent = "go";
		document.querySelector("[data-desktop-apps-window]").append(link);
		link.click();
		link.remove();
	})()`);

describe("shows its target alone", () => {
	it("a widget to the window's edges, named after it, nothing of Pi around it and no command menu", async () => {
		const b = await opened(WINDOW);
		const widget = await makeWidget(
			"Tea timer",
			"<body style='margin:0;height:100vh;background:#266;color:#fff;font:32px sans-serif;display:grid;place-items:center'>3:00",
		);
		await w.page.open(windowOf(w.home, widget));
		await b.wait(shown("[data-html-widgets-view] iframe"));
		await b.wait(`${TITLE} === "Tea timer"`);
		assert.equal(await b.evaluate(BARE), true);
		await b.settled("[data-html-widgets-view] iframe");
		await shot(w, "window-widget");
		// It lacks a pixel for a moment once it has loaded (widget-size.ts).
		await b.wait(
			`document.querySelector("[data-html-widgets-view] iframe").getBoundingClientRect().bottom === ${WINDOW.height}`,
		);
		const frame = await b.box("[data-html-widgets-view] iframe");
		assert.deepEqual([frame.x, frame.width, frame.y + frame.height], [0, WINDOW.width, WINDOW.height]);
		await b.evaluate(
			`dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", ctrlKey: true, bubbles: true }))`,
		);
		assert.equal(await b.evaluate(`document.querySelector("[role=dialog]") === null`), true);
		await b.settled("[data-html-widgets-view] iframe");
	});

	for (const [name, viewport, colorScheme] of [
		["small-light", WINDOW, "light"],
		["desktop-dark", DESKTOP, "dark"],
	] as const) {
		it(`a document, ${name}`, async () => {
			const b = await opened(viewport, { colorScheme });
			const markdown = `# Budget\n\n${"Rent, food, tea. ".repeat(20)}\n\n${"- a line\n".repeat(60)}\nThe end.`;
			const thing = await w.server.host.root(async (ctx) => {
				const { DocumentKind } = await import("@earendil-works/pi-roam/v1/markdown-documents");
				const args = { workspace: w.home, name: "Budget", input: { markdown }, by: BY };
				return (await makeThing(await ctx.get(Things, {}), DocumentKind, args, ctx)).thing;
			}, context);
			await w.page.open(windowOf(w.home, thing));
			await b.wait(says("Rent, food, tea."));
			await b.wait(`${TITLE} === "Budget"`);
			assert.equal(await b.evaluate(BARE), true);
			await shot(w, `window-document-${name}`);
			const scrolls = await b.evaluate<boolean>(`(() => {
				const all = [...document.querySelectorAll("[data-desktop-apps-window] *")];
				const scroller = all.find((each) => each.scrollHeight > each.clientHeight + 100 && getComputedStyle(each).overflowY === "auto");
				if (!scroller) return false;
				scroller.scrollTop = 1e6;
				return scroller.scrollTop > 100;
			})()`);
			assert.ok(scrolls, "what is longer than the window can be scrolled to");
		});
	}

	it("a session: its conversation and composer; a place: its own view; a thing without a view: its Settings", async () => {
		const b = await opened(WINDOW);
		const session = await w.server.host.root(async (ctx) => {
			const args = { workspace: w.home, name: "Errands", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		await w.page.open(windowOf(session));
		await b.wait(shown("[data-composer]"));
		await b.wait(`${TITLE} === "Errands"`);
		assert.equal(await b.evaluate(BARE), true);
		await shot(w, "window-session");
		await w.page.open(windowOf(w.home));
		await b.wait(`${TITLE} === "Home"`);
		await b.wait(`document.querySelector("[data-desktop-apps-window]").innerText.trim() !== ""`);
		assert.equal(await b.evaluate(BARE), true);
		await shot(w, "window-place");
		const { machine } = await makeComputer(w, w.home, "Desk PC", "windows");
		await w.page.open(windowOf(w.home, machine));
		await b.wait(shown(`[data-things-settings="thing"]`));
		assert.equal(await b.evaluate(BARE), true);
	});
});

describe("stays a window", () => {
	it("a link elsewhere opens in it, also one to a place that opens with another app; a line leads back; Back works", async () => {
		const b = await opened(WINDOW);
		const other = await makeDocument(w, w.home, "The other one");
		const thing = await makeDocument(w, w.home, "Start here");
		await w.page.open(windowOf(w.home, thing));
		await b.wait(`${TITLE} === "Start here"`);
		const follow = (href: string) => followed(b, href);
		await follow(`/at/w/${w.home}/t/${other}?from=${WINDOW_APP}`);
		await b.wait(`${TITLE} === "The other one"`);
		await b.wait(shown("[data-desktop-apps-back]"));
		assert.match(await b.evaluate("location.search"), new RegExp(WINDOW_APP));
		await shot(w, "window-elsewhere");
		// Pi opens with the coding app, and a link can name an app outright.
		for (const [href, path] of [
			[`/at/w/${w.pi}?from=${WINDOW_APP}`, `/w/${w.pi}`],
			[`/at/w/${w.home}/t/${other}?app=pi.coding.app`, `/w/${w.pi}/${w.home}/t/${other}`],
		] as const) {
			await follow(href);
			await b.wait(`location.pathname === ${JSON.stringify(path)}`);
			await b.wait(`location.pathname.startsWith("/w/") && location.search === "?app=${WINDOW_APP}"`);
			await b.wait(shown("[data-desktop-apps-window]"));
			assert.equal(await b.evaluate(BARE), true, href);
		}
		await b.click("[data-desktop-apps-back]");
		await b.wait(`${TITLE} === "Start here"`);
		assert.equal(await b.evaluate(`document.querySelector("[data-desktop-apps-back]") === null`), true);
		await b.back();
		await b.wait(`${TITLE} === "The other one"`);
		await follow("/");
		await b.wait(`${TITLE} === "Start here"`);
		await follow(`/at/w/${w.home}/t/${thing}/settings?from=${WINDOW_APP}`);
		await b.wait(shown(`[data-things-settings="thing"]`));
		assert.equal(await b.evaluate(BARE), true, "Settings stay in the window");
	});
});

describe("a reload", () => {
	// What the launchers' reload and Try again load is the address as Pi's page has put it in place since.
	it("comes up as the window again: at the start, elsewhere, in Settings, where Pi opens with another app, and after Back", async () => {
		const b = await opened(WINDOW);
		const other = await makeDocument(w, w.home, "The other one");
		const thing = await makeDocument(w, w.home, "Start here");
		/** Reloads what shows, seen from its first moment on: at the address in the bar, as a window, never as Pi. */
		const reloads = async (title: string, what = shown("[data-desktop-apps-window]")) => {
			await b.wait(`${TITLE} === ${JSON.stringify(title)}`);
			// Pi writes the address in place a moment after the page shows.
			await b.wait('location.pathname.startsWith("/w/")');
			const before = await b.evaluate("location.href");
			assert.equal(new URL(String(before)).search, `?app=${WINDOW_APP}`);
			await b.evaluate("window.before = true");
			await b.reload();
			await b.wait(`window.before === undefined && ${TITLE} === ${JSON.stringify(title)}`);
			await b.wait(what);
			assert.equal(await b.evaluate("location.href"), before);
			assert.equal(await b.evaluate(BARE), true, title);
			assert.deepEqual(await b.evaluate("window.aroundIt"), [], title);
		};
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `window.aroundIt = [];
				new MutationObserver(() => {
					const found = document.querySelector("[data-title-bar], [data-corner-button], [data-coding-rail]");
					if (found !== null) window.aroundIt.push(found.outerHTML.slice(0, 80));
				}).observe(document, { childList: true, subtree: true });`,
		});
		await w.page.open(windowOf(w.home, thing));
		await reloads("Start here");
		await followed(b, `/at/w/${w.home}/t/${other}?from=${WINDOW_APP}`);
		await reloads("The other one");
		// Pi's own place opens with the coding app.
		await followed(b, `/at/w/${w.pi}?from=${WINDOW_APP}`);
		await b.wait(`location.pathname === "/w/${w.pi}" && ${TITLE} !== "The other one"`);
		const pi = await b.evaluate<string>(TITLE);
		await reloads(pi);
		await followed(b, `/at/w/${w.home}/t/${thing}/settings?from=${WINDOW_APP}`);
		await reloads("Start here", shown(`[data-things-settings="thing"]`));
		await b.back();
		await b.wait(`location.pathname === "/w/${w.pi}"`);
		await reloads(pi);
		await b.back();
		await reloads("The other one");
		await b.back();
		await reloads("Start here");
	});

	it("comes up as the window of an app of a place that opens with another app", async () => {
		const b = await opened(WINDOW);
		await w.page.open(windowOf(w.pi));
		await b.wait('location.pathname.startsWith("/w/")');
		await b.wait(shown("[data-desktop-apps-window]"));
		await b.reload();
		await b.wait(shown("[data-desktop-apps-window]"));
		assert.equal(await b.evaluate("location.search"), `?app=${WINDOW_APP}`);
		assert.equal(await b.evaluate(BARE), true);
	});
});

describe("says why it shows nothing", () => {
	it("deleted while it shows: that it is gone, never the place around it; so after a reload", async () => {
		const b = await opened(WINDOW);
		const thing = await makeDocument(w, w.home, "Going");
		await w.page.open(windowOf(w.home, thing));
		await b.wait(`${TITLE} === "Going"`);
		await w.server.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing }, ctx), context);
		await b.wait(shown("[data-desktop-apps-cover]"));
		await b.wait(says("This isn't here any more"));
		await b.wait(says("remove this app in its window's menu"));
		assert.equal(await b.evaluate(`location.pathname`), `/at/w/${w.home}/t/${thing}`);
		await shot(w, "window-gone");
		await b.reload();
		await b.wait(shown("[data-desktop-apps-cover]"));
		assert.equal(await b.evaluate(COVERED), true);
	});

	it("no longer shared, for a guest with this one thing", async () => {
		const b = await opened(WINDOW, {
			colorScheme: "dark",
			as: (server, ctx) => person(server, { name: "Gus" }, ctx),
		});
		const owned = { ...w, me: await (await import("@earendil-works/pi-roam/v1/testing")).owner(w.server, context) };
		const thing = await makeDocument(w, w.home, "Shared");
		await giveRole(owned, w.me, "viewer", w.home, thing);
		await w.page.open(windowOf(w.home, thing));
		await b.wait(`${TITLE} === "Shared"`);
		assert.equal(await b.evaluate(BARE), true);
		await giveRole(owned, w.me, "none", w.home, thing);
		await b.wait(shown("[data-desktop-apps-cover]"));
		await shot(w, "window-unshared-dark");
	});

	it("signed out: how to sign in again, on this page alone", async () => {
		const b = await opened(WINDOW);
		const thing = await makeDocument(w, w.home, "Out");
		await b.evaluate(`localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
		await w.page.open(windowOf(w.home, thing));
		await b.wait(shown("[data-desktop-apps-signed-out]"));
		assert.ok(await b.evaluate(says("This app is signed out")));
		await shot(w, "window-signed-out");
		await w.page.open(`/at/w/${w.home}/t/${thing}`);
		await b.wait(says("Signed out"));
		assert.equal(await b.evaluate(`document.querySelector("[data-desktop-apps-signed-out]") === null`), true);
	});
});

describe("the first start", () => {
	/** An app of `thing` in the store, as an install leaves it, and its start at this Pi's own address. */
	async function startOf(thing: ThingId) {
		const app = newAppId();
		const { secret, link } = newLink("connected");
		await w.server.host.root(async (ctx) => {
			const row = {
				...{ app, person: w.me.person, name: "First", workspace: w.home, thing, system: "windows" as const },
				...{ origin: w.page.origin, machine: "", computer: "", state: "installed" as const, fetched: false },
				...{ linkMadeAt: link.madeAt, linkUntil: link.until, handedAt: NO_TIME, keyUntil: NO_TIME },
				...{ opened: false, gone: false, bare: false, createdAt: link.madeAt },
			};
			await (await ctx.get(AppsStore, {})).add({ row, icon: [], link }, ctx);
		}, context);
		return { secret, start: startAddress("", app, secret) };
	}
	const SIGN_OUT = `localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

	it("signs the window in and opens the app; the same start again goes on; signed out since, it says that it was used", async () => {
		const b = await opened(WINDOW);
		const { secret, start } = await startOf(await makeDocument(w, w.home, "First"));
		await b.evaluate(SIGN_OUT);
		await w.page.open(start);
		await b.wait(`${TITLE} === "First"`);
		assert.ok(!(await b.evaluate<string>("document.documentElement.outerHTML")).includes(secret));
		await w.page.open(start);
		await b.wait(`${TITLE} === "First"`);
		await b.evaluate(SIGN_OUT);
		await w.page.open(start);
		await b.wait(says("was used already or ran out"));
		await shot(w, "start-used");
	});

	it("leaves the link good in a browser that is signed in already, and says so", async () => {
		const b = await opened(WINDOW);
		const { start } = await startOf(await makeDocument(w, w.home, "First"));
		await w.page.open(start);
		await b.wait(says("This browser is signed in to your Pi already"));
		await shot(w, "start-other");
		await b.evaluate(SIGN_OUT);
		await w.page.open(start);
		await b.wait(`${TITLE} === "First"`);
	});

	it("the page of an app being removed ends it and says done; without its sign-in, and when the Pi is away, failed", async () => {
		const b = await opened(WINDOW);
		const { start } = await startOf(await makeDocument(w, w.home, "First"));
		const removed = "/_pi-roam/sign-in/desktop-app/removed";
		const signIn = await b.evaluate<string>(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
		const apps = () => listed(w, w.me).then((rows) => rows.length);
		await w.page.open(removed);
		await b.wait('location.hash === "#failed"');
		assert.equal(await apps(), 1, "a browser of its person is not the app");
		assert.equal(await b.evaluate(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`), signIn);
		await b.evaluate(SIGN_OUT);
		await w.page.open(start);
		await b.wait(`${TITLE} === "First"`);
		const { identifier } = (await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: 'window.fetch = async () => { throw new TypeError("offline"); };',
		})) as { readonly identifier: string };
		await w.page.open(removed);
		await b.wait('location.hash === "#failed"');
		assert.equal(await apps(), 1);
		await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		await w.page.open(`/at/w/${w.home}?app=${WINDOW_APP}`);
		await b.wait(shown("[data-desktop-apps-window]"));
		await w.page.open(removed);
		await b.wait('location.hash === "#done"');
		assert.equal(await apps(), 0);
		await shot(w, "removed");
		await b.reload();
		await b.wait('location.hash === "#failed"');
		await w.page.open(windowOf(w.home));
		await b.wait(shown("[data-desktop-apps-signed-out]"));
	});

	it("can be tried again when the Pi doesn't answer, and is in no history then either", async () => {
		const b = await opened(WINDOW);
		const { secret, start } = await startOf(await makeDocument(w, w.home, "First"));
		await b.evaluate(SIGN_OUT);
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (location.pathname.includes("desktop-app")) {
				const real = fetch;
				window.fetch = async () => { window.fetch = real; throw new TypeError("offline"); };
			}`,
		});
		const { index } = await b.history();
		await w.page.open(start);
		await b.wait(says("Your Pi didn't answer"));
		await shot(w, "start-failed");
		// A real press: the browser keeps a page left without one out of its history by itself.
		await b.click("#again");
		await b.wait(`${TITLE} === "First"`);
		const { index: now, urls } = await b.history();
		assert.equal(now, index + 1);
		assert.ok(
			urls.every((url) => !url.includes(secret) && !url.includes("sign-in/desktop-app")),
			urls.join(" "),
		);
	});
});
