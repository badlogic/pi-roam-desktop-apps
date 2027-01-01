// An app on an iPhone's home screen, in a browser that says it is one: the page that puts it there, what Safari would take
// from it, its starts, and the sheet and the list around it. That an iPhone does take it is looked at on one
// (scripts/iphone/README.md).

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, afterEach, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type Browser, DESKTOP, PHONE, person, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { ICON_SIZES } from "../icon-sizes.ts";
import { askInstall, type PageWorld, pageWorld, says, shot, shown } from "./page-world.ts";
import { ICON, listed, makeDocument, mineSignedIn, noise, photo, pluginCopy, png, request } from "./world.ts";

const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1";
const ANDROID =
	"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";
/** What Chrome on Android says with "Desktop site" on. */
const DESKTOP_SITE =
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const PHONE_PAGE = "/x/badlogic.desktop-apps/phone";
const TITLE = "document.title";
const BARE = `document.querySelector("[data-title-bar], [data-corner-button], [data-coding-rail]") === null`;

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

async function opened(
	viewport: Viewport,
	{
		isIphone = true,
		isAndroid = false,
		language = "en-US",
		...options
	}: { isIphone?: boolean; isAndroid?: boolean; language?: string; colorScheme?: "light" | "dark" } = {},
) {
	w = await pageWorld(plugin, viewport, options);
	const b = w.page.browser;
	const userAgent = isAndroid ? ANDROID : isIphone ? IPHONE : await b.evaluate<string>("navigator.userAgent");
	await b.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
	return b;
}

/** A new app of the page's person, and its link at this Pi's own address, where the browser is. */
async function linkOf(name: string, thing?: string, icon = ICON): Promise<{ app: string; path: string }> {
	const args = {
		workspace: w.home,
		name,
		icon,
		system: "phone" as const,
		...(thing && { thing: thing as never }),
	};
	const handed = await mineSignedIn(w, w.me, (apps, ctx) => apps.download(args, ctx));
	assert.ok(handed.kind === "phone");
	const { pathname, hash } = new URL(handed.url);
	return { app: handed.app, path: pathname + hash };
}

type Manifest = Record<"name" | "id" | "start_url" | "scope" | "display", string> & {
	readonly icons: readonly { readonly src: string; readonly sizes: string }[];
};

/** What the browser reads of the page's manifest. */
async function manifestOf(b: Browser): Promise<Manifest> {
	const { data, errors } = (await b.call("Page.getAppManifest")) as { data: string; errors: readonly object[] };
	assert.deepEqual(errors, []);
	return JSON.parse(data);
}

const SIGN_OUT = `localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`;
const isSignedIn = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`;

/** The path and fragment a home screen opens the app at. */
const startOf = ({ start_url }: Manifest) => start_url.slice(new URL(start_url).origin.length);

describe("the page that puts an app on the home screen", () => {
	for (const [name, language, colorScheme, words, share] of [
		["light", "en-US", "light", "Tap Add to Home Screen.", "then View More, if it is there"],
		["german-dark", "de-AT", "dark", "Zum Home-Bildschirm", "dann auf „Mehr anzeigen“, falls es da ist"],
	] as const)
		it(`works signed out, says what to do, and is an app of its own to the browser: ${name}`, async () => {
			const b = await opened(PHONE, { language, colorScheme });
			const thing = await makeDocument(w, w.home, "Plan");
			const { app, path } = await linkOf("The plan 🦊", thing);
			await b.evaluate(SIGN_OUT);
			await w.page.open(path);
			await b.wait(says(words));
			await b.wait(says(share));
			await shot(w, `phone-page-${name}`);
			// An iPhone SE, below its status bar of 20 points: Safari's Share sheet covers all from 285 points down.
			await b.call("Emulation.setDeviceMetricsOverride", {
				width: 375,
				height: 560,
				deviceScaleFactor: 2,
				mobile: true,
			});
			await b.settled("#steps");
			await shot(w, `phone-page-small-${name}`);
			const end = await b.evaluate<number>('document.querySelector("#steps").getBoundingClientRect().bottom');
			assert.ok(end <= 255, `every step is above the Share sheet: they end at ${end}`);
			// An iPad mini: there the sheet hangs at the right, from 350 points on.
			await b.call("Emulation.setDeviceMetricsOverride", {
				width: 744,
				height: 1000,
				deviceScaleFactor: 2,
				mobile: true,
			});
			await b.settled("#steps");
			const right = await b.evaluate<number>('document.querySelector("main").getBoundingClientRect().right');
			assert.ok(right <= 350, `the steps are beside the sheet on an iPad: they end at ${right}`);
			const secret = path.split(".").at(-1)!;
			assert.equal(
				await b.evaluate("location.href"),
				`${w.page.origin}${PHONE_PAGE}`,
				"the key is out of the address",
			);
			assert.ok(!(await b.evaluate<string>("document.documentElement.outerHTML")).includes(secret));

			const manifest = await manifestOf(b);
			assert.deepEqual(
				[manifest.name, manifest.display, manifest.scope],
				["The plan 🦊", "standalone", `${w.page.origin}/`],
			);
			assert.equal(manifest.id, `${w.page.origin}${PHONE_PAGE}/${app}`, "another app than Pi's, and than any other");
			assert.ok(
				startOf(manifest).startsWith(`/at/w/${w.home}/t/${thing}?app=badlogic.desktop-apps.window#start=${app}.`),
			);
			assert.deepEqual(
				manifest.icons.map(({ sizes }) => sizes),
				["256x256", "512x512"],
			);
			assert.match(
				await b.evaluate('document.querySelector("link[rel=apple-touch-icon]").href'),
				/^data:image\/png/,
			);
			assert.equal(await b.evaluate(TITLE), "The plan 🦊");
			assert.equal(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);

			await b.reload();
			await b.wait(says(words));
			assert.equal(startOf(await manifestOf(b)), startOf(manifest), "a reload brings the same start");
		});

	it("asks for nothing elsewhere, so the link stays good; says when it was used, and when the Pi is away", async () => {
		const b = await opened(PHONE, { isIphone: false });
		const { path } = await linkOf("Plan");
		await w.page.open(path);
		await b.wait(says("Open this on a phone or tablet"));
		await shot(w, "phone-page-elsewhere");
		await b.call("Emulation.setUserAgentOverride", { userAgent: IPHONE, acceptLanguage: "en-US" });
		const { identifier } = (await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source:
				"const real = fetch; let times = 0; window.fetch = (...args) => times++ === 0 ? Promise.reject(new TypeError('offline')) : real(...args);",
		})) as { readonly identifier: string };
		await b.reload();
		await b.wait(says("Your Pi didn't answer"));
		await b.click("#go");
		await b.wait(says("Tap Add to Home Screen."));
		await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		await b.evaluate("sessionStorage.clear()");
		await w.page.open(path);
		await b.wait(says("was used already or ran out"));
		await shot(w, "phone-page-used");
	});
});

describe("an app on the home screen", () => {
	/** Opens `start` as a home screen does: it leads on at once, so nobody waits for its own document. */
	const go = (b: Browser, start: string) => b.evaluate(`void (location.href = ${JSON.stringify(start)})`);

	/** The app's start address, as the home screen keeps it, in a browser that has nothing yet. */
	async function added(b: Browser, name: string, thing: string): Promise<{ app: string; start: string }> {
		const { app, path } = await linkOf(name, thing);
		await w.page.open(path);
		await b.wait('document.querySelector("link[rel=manifest]") !== null');
		const start = startOf(await manifestOf(b));
		await b.evaluate(`sessionStorage.clear(); ${SIGN_OUT}`);
		return { app, start };
	}

	it("signs in by itself at its first start and shows its thing alone; every later start opens it at once", async () => {
		const b = await opened(PHONE);
		const { app, start } = await added(b, "Plan", await makeDocument(w, w.home, "Plan"));
		await go(b, start);
		await b.wait(`${TITLE} === "Plan" && ${isSignedIn}`);
		await b.wait(shown("[data-desktop-apps-window]"));
		assert.equal(await b.evaluate(BARE), true);
		assert.equal(await b.evaluate("location.hash"), "");
		await shot(w, "phone-window");
		const row = (await listed(w, w.me)).find((each) => each.app === app)!;
		assert.deepEqual([row.system, row.opened, row.lastUsedAt !== null], ["ios", true, true]);

		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (location.pathname.includes("sign-in/desktop-app")) document.cookie = "asked=1";
				// Before any deferred code: Pi's own page drops a fragment later.
				document.addEventListener("readystatechange", () => { window.atFirst ??= location.hash; });`,
		});
		await w.page.open("/tokens.css");
		await go(b, start);
		await b.wait(`${TITLE} === "Plan"`);
		assert.equal(await b.evaluate("window.atFirst"), "", "the start is out of the address at once");
		assert.equal(await b.evaluate("document.cookie"), "", "no sign-in page on the way");
	});

	it("removed in the Pi it says that it is signed out, also at its next start", async () => {
		const b = await opened(PHONE, { colorScheme: "dark" });
		const { app, start } = await added(b, "Plan", await makeDocument(w, w.home, "Plan"));
		await go(b, start);
		await b.wait(`${TITLE} === "Plan" && ${isSignedIn}`);
		await mineSignedIn(w, w.me, (apps, ctx) => apps.remove({ app: app as never }, ctx));
		await b.wait(shown("[data-desktop-apps-signed-out]"));
		await shot(w, "phone-signed-out-dark");
		await w.page.open("/tokens.css");
		await go(b, start);
		await b.wait(says("was used already or ran out"));
	});

	it("says that the Pi can't be reached where the page would stay empty, and goes on once it can", async () => {
		const b = await opened(PHONE);
		const { start } = await added(b, "Plan", await makeDocument(w, w.home, "Plan"));
		await go(b, start);
		await b.wait(`${TITLE} === "Plan" && ${isSignedIn}`);
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `(() => {
				const [Socket, real] = [WebSocket, fetch];
				window.WebSocket = class extends Socket { constructor(url, ...more) { super(window.isUp ? url : "ws://127.0.0.1:1/", ...more); } };
				window.fetch = (...args) => window.isUp ? real(...args) : Promise.reject(new TypeError("offline"));
			})()`,
		});
		await b.reload();
		await b.wait(shown("[data-desktop-apps-away]"));
		await shot(w, "phone-away");
		await b.evaluate("window.isUp = true");
		await b.wait(shown("[data-desktop-apps-window]"));
		await b.wait('document.querySelector("[data-desktop-apps-away]") === null');
		w.page.browser.errors.length = 0;
	});

	it("keeps clear of the status bar and the home bar", async () => {
		const b = await opened(PHONE);
		const { start } = await added(b, "Plan", await makeDocument(w, w.home, "Plan"));
		await b.call("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34 } });
		await go(b, start);
		await b.wait(`${TITLE} === "Plan"`);
		await b.wait(says("Plan"));
		assert.doesNotMatch(await b.evaluate('document.querySelector("meta[name=viewport]").content'), /maximum-scale/);
		const [top, bottom] = await b.evaluate<[number, number]>(`(() => {
			const { paddingTop, paddingBottom } = getComputedStyle(document.querySelector("[data-desktop-apps-window]"));
			return [parseFloat(paddingTop), parseFloat(paddingBottom)];
		})()`);
		assert.deepEqual([top, bottom], [59, 34]);
	});

	it("doesn't zoom in on a field from the home screen; says how it is removed when its thing is gone", async () => {
		const b = await opened(PHONE, { language: "de-AT" });
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source:
				'document.addEventListener("securitypolicyviolation", (refused) => { window.refused = refused.effectiveDirective; });',
		});
		const thing = await makeDocument(w, w.home, "Plan");
		const { start } = await added(b, "Plan", thing);
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: "Object.defineProperty(navigator, 'standalone', { value: true });",
		});
		await go(b, start);
		await b.wait(`${TITLE} === "Plan"`);
		assert.match(await b.evaluate('document.querySelector("meta[name=viewport]").content'), /, maximum-scale=1$/);
		// An iPhone shows nothing until the manifest its page names has come: here it is asked for, and refused.
		await b.call("Page.getAppManifest");
		await b.wait('window.refused === "manifest-src"');
		await w.server.host.root(
			async (ctx) => (await ctx.get(Things, {})).remove({ thing: thing as never }, ctx),
			context,
		);
		await b.wait(shown("[data-desktop-apps-cover]"));
		await b.wait(says("in deinem Pi entfernen"));
		await shot(w, "phone-gone-german");
	});
});

/** The page is an app's on the home screen, by its display mode, as on Android. */
const STANDALONE = `{ const real = matchMedia.bind(window); window.matchMedia = (query) => query === "(display-mode: standalone)" ? { matches: true } : real(query); }`;

/** What Pi's worker leaves once Pi's app has started under /pwa/: without it an app's window is an old Pi app's. */
const MOVED = 'caches.open("pi-roam-app-started").then(() => 1)';

/** Whether the Pi of this test lives under /pwa/ on Android: one newer than 1.12. */
const hasMoved = async () => {
	const style = await fetch(`${w.page.origin}/pwa${PHONE_PAGE}/page.css`);
	return style.headers.get("content-type")?.startsWith("text/css") === true;
};

/** Takes what is copied, which a browser under test may refuse. */
const COPIES =
	"Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } });";

describe("in a Pi app from before its move", () => {
	for (const [name, language, colorScheme, title, last] of [
		[
			"light",
			"en-US",
			"light",
			"Pi's app on this phone is an old one",
			["Tap your circle at the top right, then Add to home screen", "Then add Pi again"],
		],
		[
			"german-dark",
			"de-AT",
			"dark",
			"Die App von Pi auf diesem Handy ist eine alte",
			[
				"Tippe oben rechts auf deinen Kreis, dann auf „Zum Home-Bildschirm hinzufügen“",
				"Füge danach Pi wieder hinzu",
			],
		],
	] as const) {
		it(`the sheet says the whole way, and opens nothing: ${name}`, async () => {
			const b = await opened(PHONE, { isAndroid: true, language, colorScheme });
			await b.call("Page.addScriptToEvaluateOnNewDocument", { source: `${STANDALONE} ${COPIES}` });
			const thing = await makeDocument(w, w.home, "Plan");
			await w.page.open(`/at/w/${w.home}/t/${thing}`);
			await askInstall(b);
			await b.wait(shown(`[data-desktop-apps-old-pi="${(await hasMoved()) ? "moved" : "stays"}"]`));
			await b.wait(says(title));
			await b.wait(says(last[(await hasMoved()) ? 0 : 1]));
			assert.equal(await b.evaluate('document.querySelector("[data-desktop-apps-here]")'), null);
			await b.settled("[data-desktop-apps-sheet]");
			await shot(w, `old-pi-sheet-${name}`);
			await b.click("[data-desktop-apps-old-pi] [data-desktop-apps-copy]");
			await b.wait("window.copied !== undefined");
			assert.match(await b.evaluate("window.copied"), new RegExp(`^${w.page.origin}/.*/t/${thing}(\\?|$)`));
			assert.deepEqual(await listed(w, w.me), [], "nothing was made for it");
		});

		it(`so does the install page, with no ⋮, and the key stays good: ${name}`, async () => {
			const b = await opened(PHONE, { isAndroid: true, language, colorScheme });
			await b.call("Page.addScriptToEvaluateOnNewDocument", { source: `${STANDALONE} ${COPIES}` });
			const { path } = await linkOf("Plan");
			await w.page.open(path);
			await b.wait(says(title));
			await b.wait(says(last[(await hasMoved()) ? 0 : 1]));
			if (await hasMoved()) assert.equal(await b.evaluate('document.body.innerText.includes("⋮")'), false);
			assert.equal(await b.evaluate('document.getElementById("note").hidden'), true);
			await shot(w, `old-pi-page-${name}`);
			await b.click("#go");
			await b.wait("window.copied !== undefined");
			assert.equal(await b.evaluate("window.copied"), `${w.page.origin}${(await hasMoved()) ? "/" : path}`);
			const other = await request(w, `${PHONE_PAGE}/data`, {
				body: { token: path.split("#")[1], system: "android" },
			});
			assert.equal(other.status, 200);
		});
	}
});

it("an install page opened in an app on an iPhone leads to Safari, its key unused", async () => {
	const b = await opened(PHONE, { language: "de-AT", colorScheme: "dark" });
	await b.call("Page.addScriptToEvaluateOnNewDocument", {
		source: "Object.defineProperty(navigator, 'standalone', { value: true });",
	});
	const { path } = await linkOf("Plan");
	await w.page.open(path);
	await b.wait(says("Nur Safari kann eine App hinzufügen"));
	await b.wait(says("Safari öffnen"));
	await shot(w, "iphone-in-an-app-german-dark");
	const other = await request(w, `${PHONE_PAGE}/data`, { body: { token: path.split("#")[1], system: "ios" } });
	assert.equal(other.status, 200);
});

describe("on Android", () => {
	/** Chrome offers the install: this browser doesn't, so the page is told as Chrome tells it. */
	const offer = (b: Browser, outcome = "accepted") =>
		b.evaluate(`dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
			prompt: () => { window.prompted = (window.prompted ?? 0) + 1; },
			userChoice: Promise.resolve({ outcome: ${JSON.stringify(outcome)} }),
		}))`);
	const onPage = async (b: Browser, name: string, thing?: string) => {
		const { app, path } = await linkOf(name, thing);
		await w.page.open(path);
		await b.wait('document.querySelector("link[rel=manifest]") !== null');
		return { app, path, manifest: await manifestOf(b) };
	};
	const startAt = (manifest: Manifest) => new URL(manifest.start_url).pathname + new URL(manifest.start_url).search;
	const inFrame = (expression: string) =>
		`((document) => ${expression})(document.querySelector("iframe")?.contentDocument ?? new Document())`;
	const isFramed = (title: string) =>
		`${TITLE} === ${JSON.stringify(title)} && ${inFrame('document.querySelector("[data-desktop-apps-window]") !== null')}`;
	const KEPT = 'localStorage.getItem("badlogic.desktop-apps.phone")';

	it("its manifest's address stays below what Android takes, whatever the icon: a longer one installs nothing", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		const length = async (icon: Buffer[]) => {
			const { path } = await linkOf("Ein schönes Foto \u{1f3d4}", undefined, icon);
			// Another page between: a link to the same one changes its fragment alone.
			await w.page.open(`${PHONE_PAGE}/page.css`);
			await w.page.open(path);
			await b.wait('document.querySelector("link[rel=manifest]") !== null');
			const { icons } = await manifestOf(b);
			assert.deepEqual([icons.length, icons[0]!.src.slice(0, 22)], [1, "data:image/png;base64,"]);
			assert.ok(Number.parseInt(icons[0]!.sizes, 10) >= 144, "Chrome installs nothing with a smaller one");
			return b.evaluate<number>('document.querySelector("link[rel=manifest]").href.length');
		};
		assert.ok((await length(ICON)) <= 30_000);
		assert.ok((await length(ICON_SIZES.map((size) => photo(size)))) <= 30_000, "a picture full of detail");
		const worst = await length(ICON_SIZES.map((size) => (size === 512 ? noise(size) : png(size))));
		assert.ok(worst <= 30_000, `nothing but noise: ${worst}`);
	});

	it("signed in there, one press installs it; it has a scope of its own and opens with that sign-in, in a frame", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		const thing = await makeDocument(w, w.home, "Plan");
		const before = await b.evaluate(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
		const { app, manifest } = await onPage(b, "The plan", thing);
		const scope = `${w.page.origin}${PHONE_PAGE}/app/${app}/`;
		assert.deepEqual([manifest.id, manifest.scope, manifest.display], [scope, scope, "standalone"]);
		assert.ok(manifest.start_url.startsWith(`${scope}?open=`) && !manifest.start_url.includes("#"));
		await offer(b);
		await b.wait(shown("#go"));
		await shot(w, "android-install");
		await b.evaluate(
			"{ const real = setTimeout; window.setTimeout = (run, ms) => real(run, ms > 20_000 ? 500 : ms); }",
		);
		await b.click("#go");
		await b.wait("window.prompted === 1");
		// Chrome says so as an install starts, and of one that fails: the page promises nothing by it.
		await b.evaluate('dispatchEvent(new Event("appinstalled"))');
		await b.wait('document.getElementById("text").textContent.startsWith("Chrome installs it")');
		await b.wait('document.getElementById("text").textContent === "Its icon isn\'t on the home screen?"');
		assert.equal(await b.evaluate('document.getElementById("go").textContent'), "Try again");
		assert.equal(await b.evaluate(KEPT), null, "no sign-in of its own");
		assert.deepEqual(await listed(w, w.me), []);

		await w.page.open(startAt(manifest));
		await b.wait(isFramed("Plan"));
		await shot(w, "android-window");
		assert.equal(await b.evaluate(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`), before);
		assert.ok((await b.evaluate<string>("location.href")).startsWith(scope), "its address stays below its scope");
		assert.equal(await b.evaluate(inFrame(BARE)), true);
		await b.reload();
		await b.wait(isFramed("Plan"));
	});

	it("after a reload it is where it was, and Back leaves no step that does nothing", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		const [one, two] = [await makeDocument(w, w.home, "One"), await makeDocument(w, w.home, "Two")];
		const { manifest } = await onPage(b, "One", one);
		await w.page.open(startAt(manifest));
		await b.wait(isFramed("One"));
		const before = await b.evaluate<number>("navigation.currentEntry.index");
		const to = `/at/w/${w.home}/t/${two}`;
		await b.evaluate(
			inFrame(
				`(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(to)}; document.body.append(a); a.click(); a.remove(); })()`,
			),
		);
		await b.wait(isFramed("Two"));
		await b.reload();
		await b.wait(isFramed("Two"));
		assert.equal(await b.evaluate("navigation.currentEntry.index"), before);
		const { currentIndex, entries } = (await b.call("Page.getNavigationHistory")) as {
			currentIndex: number;
			entries: { url: string }[];
		};
		assert.ok(!entries[currentIndex - 1]?.url.includes("/app/"), "Back leaves the app");
	});

	it("signed out there, it signs in by itself at its first start, and keeps to that sign-in", async () => {
		const b = await opened(PHONE, { isAndroid: true, language: "de-AT", colorScheme: "dark" });
		const thing = await makeDocument(w, w.home, "Plan");
		const { app, path } = await linkOf("Plan", thing);
		await b.evaluate(SIGN_OUT);
		await w.page.open(path);
		await b.wait('document.querySelector("link[rel=manifest]") !== null');
		const manifest = await manifestOf(b);
		const { [app]: kept } = JSON.parse(await b.evaluate(KEPT)) as Record<string, { start: string }>;
		assert.ok(
			!JSON.stringify(manifest).includes(kept!.start.split(".")[1]!),
			"Google sees the manifest: no secret in it",
		);
		await offer(b);
		await b.wait(says("Installieren"));
		await shot(w, "android-install-german-dark");
		await b.evaluate(`void (location.href = ${JSON.stringify(startAt(manifest))})`);
		await b.wait(`${isSignedIn} && ${isFramed("Plan")}`);
		assert.deepEqual(
			(await listed(w, w.me)).map(({ system, opened }) => [system, opened]),
			[["android", true]],
		);
		await mineSignedIn(w, w.me, (apps, ctx) => apps.remove({ app: app as never }, ctx));
		await b.wait(inFrame('document.querySelector("[data-desktop-apps-signed-out]") !== null'));
		await b.evaluate(`localStorage.clear()`);
		await b.reload();
		await b.wait(says("Diese App ist abgemeldet"));
		await shot(w, "android-signed-out-german-dark");
	});

	it("nothing offered: the menu's steps, and what to do when Pi's own app is in the way; a reload keeps it", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		await onPage(b, "Plan");
		await b.wait(says("Tap Add to Home screen, or Install and create shortcut."));
		// A Pi newer than 1.12 has its own app below /pwa/ on Android: there an old one goes by opening Pi once.
		const isMoved = await hasMoved();
		await b.wait(says(isMoved ? "Or open Pi once: the phone renews it" : "app on this phone is in the way."));
		await shot(w, "android-no-offer");
		await b.reload();
		await b.wait(says("Asking the browser"));
		await offer(b, "dismissed");
		await b.wait(shown("#go"));
	});

	it("in Pi's own app, in a window of its own, it shows the menu's steps at once", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		await b.evaluate(MOVED);
		await b.call("Page.addScriptToEvaluateOnNewDocument", { source: STANDALONE });
		await w.page.open((await linkOf("Plan")).path);
		await b.wait(says("Tap Add to Home screen, or Install and create shortcut."));
		assert.equal(await b.evaluate("location.href"), `${w.page.origin}${PHONE_PAGE}`);
		assert.equal(await b.evaluate('document.getElementById("note").hidden'), true, "nothing is in the way there");
		await shot(w, "android-in-pis-app");
		await b.evaluate('dispatchEvent(new Event("appinstalled"))');
		await b.wait('document.getElementById("text").textContent.startsWith("Chrome installs it")');
	});

	it("the sheet in Pi's own app opens the page in a window of its own, where Chrome has its menu", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `${STANDALONE} window.open = (...args) => { window.led = args; return null; };`,
		});
		await b.evaluate(MOVED);
		await w.page.open(`/at/w/${w.home}`);
		await askInstall(b);
		await b.wait(shown("[data-desktop-apps-here]"));
		await b.settled("[data-desktop-apps-sheet]");
		await b.click("[data-desktop-apps-here]");
		await b.wait("window.led !== undefined");
		const [url, target, features] = await b.evaluate<string[]>("window.led");
		assert.match(url!, /^https:\/\/pi\.example\.test\/x\/badlogic\.desktop-apps\/phone#/);
		assert.deepEqual([target, features], ["_blank", "noopener"]);
		await b.wait(shown("[data-desktop-apps-open]"));
		assert.equal(await b.evaluate('document.querySelector("[data-desktop-apps-open]").target'), "_blank");
	});

	it("in Radius's frame the sheet opens the page in a new tab, as no page at the Pi's own address stands in it", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		await w.page.open(`/at/w/${w.home}`);
		await askInstall(b);
		await b.wait(shown("[data-desktop-apps-here]"));
		await b.settled("[data-desktop-apps-sheet]");
		await b.evaluate("window.parent = {}; window.open = (...args) => { window.led = args; return null; };");
		await b.click("[data-desktop-apps-here]");
		await b.wait("window.led !== undefined");
		const [url, target] = await b.evaluate<string[]>("window.led");
		assert.match(url!, /^https:\/\/pi\.example\.test\/x\/badlogic\.desktop-apps\/phone#/);
		assert.equal(target, "_blank");
	});

	it("its page shows nothing but a window of this Pi, whatever its address says", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		const window = `/at/w/${w.home}?app=badlogic.desktop-apps.window`;
		for (const open of [
			`https://elsewhere.example${window}`,
			`//elsewhere.example${window}`,
			"/",
			"javascript:alert(1)",
			"",
		]) {
			await w.page.open(`${PHONE_PAGE}/app/abcdefghijkl/?open=${encodeURIComponent(open)}`);
			await b.wait(says("This link was used already or ran out"));
			assert.equal(await b.evaluate('document.querySelector("iframe")'), null, open);
		}
	});

	it("a browser someone else is signed in with is told so", async () => {
		const b = await opened(PHONE, { isAndroid: true });
		const { path } = await linkOf("Plan");
		const other = await person(w.server, { name: "Gus", in: [w.home], role: "editor" }, context);
		const { token } = await w.server.host.root(
			async (ctx) =>
				(await ctx.get(SignIns, {})).issue(
					{ person: other.person, name: "Gus", provider: "test", subject: "g", label: "g", kind: "browser" },
					ctx,
				),
			context,
		);
		await b.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
		await w.page.open(path);
		await b.wait(says("Someone else is signed in here"));
	});

	for (const [name, agent, words] of [
		["Firefox", "Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0", "Go on in Chrome"],
		["Samsung Internet", `${ANDROID} SamsungBrowser/29.0`, "Tap ☰ at the bottom right."],
		['Chrome with "Desktop site" on', DESKTOP_SITE, "Tap ⋮ at the top right."],
		["a page inside another app", ANDROID.replace("; K)", "; K; wv)"), "Go on in Chrome"],
	] as const)
		it(`${name} gets its own line`, async () => {
			const b = await opened(PHONE, { isAndroid: true });
			await b.call("Emulation.setUserAgentOverride", {
				...{ userAgent: agent, acceptLanguage: "en-US" },
				platform: agent === DESKTOP_SITE ? "Linux armv81" : "Linux x86_64",
			});
			// This browser has the event whatever it says it is; Firefox hasn't.
			if (name === "Firefox")
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: "delete window.onbeforeinstallprompt; delete Window.prototype.onbeforeinstallprompt;",
				});
			const { path } = await linkOf("Plan");
			await w.page.open(path);
			await b.wait(says(words));
			if (words !== "Go on in Chrome") return;
			const other = await request(w, `${PHONE_PAGE}/data`, {
				body: { token: path.split("#")[1], system: "android" },
			});
			assert.equal(other.status, 200, "the link is still good");
		});
});

describe("the sheet", () => {
	const READY = shown('[data-desktop-apps-computers="ready"]');
	const openSheet = async (b: Browser, path: string) => {
		await w.page.open(path);
		await b.wait('location.pathname.startsWith("/w/")');
		await askInstall(b);
		await b.wait(READY);
		await b.settled("[data-desktop-apps-sheet]");
	};

	it("on an iPhone has this one first, and a press leads to the page that says how", async () => {
		const b = await opened(PHONE);
		await openSheet(b, `/at/w/${w.home}/t/${await makeDocument(w, w.home, "Plan")}`);
		await shot(w, "sheet-iphone-light");
		const order = await b.evaluate<string[]>(
			'[...document.querySelectorAll("[data-desktop-apps-sheet] :is([data-desktop-apps-here], [data-desktop-apps-download])")].map((row) => row.dataset.desktopAppsDownload ?? "here")',
		);
		assert.deepEqual(order, ["here", "windows", "macos"]);
		// The Pi's own address is another than the test's: where it leads is what counts.
		await b.call("Page.addScriptToEvaluateOnNewDocument", { source: "" });
		await b.evaluate(
			`navigation.addEventListener("navigate", (event) => { if (new URL(event.destination.url).pathname === ${JSON.stringify(PHONE_PAGE)}) { event.preventDefault(); window.led = event.destination.url; } })`,
		);
		await b.click("[data-desktop-apps-here]");
		await b.wait("window.led !== undefined");
		assert.match(
			await b.evaluate("window.led"),
			/^https:\/\/pi\.example\.test\/x\/badlogic\.desktop-apps\/phone#[a-z0-9]+\./,
		);
		await b.wait(shown('[data-desktop-apps-handed="phone"]'));
		await b.settled('[data-desktop-apps-handed="phone"]');
		await shot(w, "handed-iphone-light");
	});

	it("in Pi's own app on an iPhone hands the page to Safari, which alone can add it", async () => {
		const b = await opened(PHONE, { colorScheme: "dark" });
		await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: "Object.defineProperty(navigator, 'standalone', { value: true });",
		});
		await openSheet(b, `/at/w/${w.home}`);
		await b.click("[data-desktop-apps-here]");
		await b.wait(shown("[data-desktop-apps-open]"));
		assert.match(
			await b.evaluate('document.querySelector("[data-desktop-apps-open]").href'),
			/^x-safari-https:\/\/pi\.example\.test\/x\/badlogic\.desktop-apps\/phone#/,
		);
	});

	for (const [name, language, colorScheme, words] of [
		["desktop-light", "en-US", "light", "Scan this with the phone's camera"],
		["german-desktop-dark", "de-AT", "dark", "Scanne das mit der Kamera des Handys"],
	] as const)
		it(`on a computer shows a QR code; the list has the app, how it is removed, and adds it again: ${name}`, async () => {
			const b = await opened(DESKTOP, { isIphone: false, language, colorScheme });
			await openSheet(b, `/at/w/${w.home}/t/${await makeDocument(w, w.home, "Plan")}`);
			await b.evaluate('document.querySelector("[data-desktop-apps-download=phone]").scrollIntoView()');
			await b.click('[data-desktop-apps-download="phone"]');
			await b.wait(shown("[data-desktop-apps-code] :is(svg, img, canvas)"));
			await b.wait(says(words));
			await b.settled('[data-desktop-apps-handed="phone"]');
			await shot(w, `code-${name}`);
			await b.click("[data-desktop-apps-mine]");
			await b.wait(shown('[data-desktop-apps-state="stateScan"]'));
			await b.wait(shown('[data-desktop-apps-how="phone"]'));
			await shot(w, `apps-iphone-${name}`);
			const { app } = (await listed(w, w.me))[0]!;
			await b.click(`[data-desktop-apps-renew="${app}"]`);
			await b.wait(shown("[data-desktop-apps-code]"));
			await b.settled(`[data-desktop-apps-remove="${app}"]`);
			await b.click(`[data-desktop-apps-remove="${app}"]`);
			await b.wait(shown("[data-things-confirm-go]"));
			await b.settled("[data-things-confirm-go]");
			await b.click("[data-things-confirm-go]");
			await b.wait('document.querySelector("[data-desktop-apps-app]") === null');
			assert.deepEqual(await listed(w, w.me), []);
		});
});
