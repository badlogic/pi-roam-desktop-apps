// The Install as app sheet and the list of a person's apps, in a browser on a Pi with computers that are folders: opened
// from a rail row's menu, a tab's and the command menu, on a desktop and a phone, light and dark, in English and
// German. Full pages: the bar, the rail and the settings around it are what it is opened from.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Browser, DESKTOP, PHONE, person, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import * as layout from "@earendil-works/pi-roam/v1/web/layout";
import { TabMenuActions } from "../tab-menu.ts";
import { askInstall, comes, type PageWorld, pageWorld, saveTo, says, shot, shown } from "./page-world.ts";
import {
	BY,
	ICON,
	listed,
	makeComputer,
	makeDocument,
	mineSignedIn,
	pluginCopy,
	redeem,
	request,
	startIn,
	startOf,
} from "./world.ts";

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

async function opened(viewport: Viewport, options?: Parameters<typeof pageWorld>[2]) {
	w = await pageWorld(plugin, viewport, options);
	return w.page.browser;
}

const READY = shown('[data-desktop-apps-computers="ready"]');

/** Opens the sheet on `path`, by the command. */
async function openSheet(b: Browser, path: string): Promise<void> {
	await w.page.open(path);
	await b.wait('location.pathname.startsWith("/w/")');
	await askInstall(b);
	await b.wait(READY);
	await b.settled("[data-desktop-apps-sheet]");
}

const installedIn = async (folder: string) => {
	const root = join(folder, "Pi Apps/apps");
	const [app] = existsSync(root) ? await readdir(root) : [];
	return app === undefined ? undefined : JSON.parse(await readFile(join(root, app, "app.json"), "utf8"));
};
const nameOf = (b: Browser) => b.evaluate<string>('document.querySelector("[data-desktop-apps-name]").value');
/** The colour of the preview at its middle left, inside its corner. */
const COLOUR = `(() => {
	const canvas = document.querySelector("[data-desktop-apps-sheet] canvas");
	return [...canvas.getContext("2d").getImageData(12, 96, 1, 1).data].join();
})()`;

describe("the sheet", () => {
	it("installs on a connected computer: name, colour and letter chosen; then the app is in the list, and removed", async () => {
		const b = await opened(DESKTOP);
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		await makeComputer(w, w.home, "Mac mini", "macos-15");
		await makeComputer(w, w.home, "Linux box", "linux");
		const off = await makeComputer(w, w.home, "Old laptop", "windows");
		await writeFile(join(off.folder, "offline"), "");
		const thing = await makeDocument(w, w.home, "Budget");
		await openSheet(b, `/at/w/${w.home}/t/${thing}`);
		await shot(w, "sheet-desktop-light");
		assert.equal(await nameOf(b), "Budget");
		const rows = await b.evaluate<string[]>(
			'[...document.querySelectorAll("[data-desktop-apps-computer]")].map((row) => row.innerText.replaceAll("\\n", " "))',
		);
		assert.deepEqual(
			rows,
			["Desk PC Windows", "Mac mini macOS", "Old laptop Offline"],
			"no Linux; what is off is there, greyed",
		);
		assert.equal(
			await b.evaluate(
				`document.querySelector('[data-desktop-apps-computer="${off.machine}"]').matches(":disabled, [aria-disabled=true], :has(:disabled)")`,
			),
			true,
		);
		const before = await b.evaluate(COLOUR);
		await b.click('[data-desktop-apps-icon="letter"]');
		await b.evaluate('document.querySelectorAll("[name=desktop-apps-colour]")[3].click()');
		await b.wait(`${COLOUR} !== ${JSON.stringify(before)}`);
		await b.evaluate('document.querySelector("[data-desktop-apps-name]").select()');
		await b.type("[data-desktop-apps-name]", " 家計 🦊");
		await shot(w, "sheet-letter");
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		await b.wait(says("Installed on Desk PC"));
		await shot(w, "installed-desktop-light");
		const app = await installedIn(pc.folder);
		assert.match(app.name, /家計 🦊$/);
		const ico = await readFile(join(pc.folder, "Pi Apps/apps", app.id, "icon.ico"));
		assert.equal(ico.readUInt16LE(4), 5);

		await b.click("[data-desktop-apps-mine]");
		await b.wait(shown(`[data-desktop-apps-app="${app.id}"]`));
		await b.settled(`[data-desktop-apps-app="${app.id}"]`);
		assert.match(await b.evaluate("location.search"), /modal=pi\.chrome\.me\/desktop-apps/);
		await b.wait(says("never opened"));
		await shot(w, "apps-desktop-light");
		await b.click(`[data-desktop-apps-remove="${app.id}"]`);
		await b.wait(shown("[data-things-confirm-go]"));
		await b.settled("[data-things-confirm-go]");
		await b.click("[data-things-confirm-go]");
		await b.wait(`document.querySelector('[data-desktop-apps-app]') === null`);
		await b.wait(says("is removed."));
		assert.equal(await installedIn(pc.folder), undefined);
	});

	it("hands out a Windows file, the same app when it is downloaded again, and a Mac command with Copy", async () => {
		const b = await opened(DESKTOP, { colorScheme: "dark" });
		const thing = await makeDocument(w, w.home, "Budget");
		await openSheet(b, `/at/w/${w.home}/t/${thing}`);
		await shot(w, "sheet-desktop-dark");
		await saveTo(w, w.server.home);
		/** The start address in the file saved last, once it is another than `before`. */
		const saved = async (before?: string): Promise<string> => {
			for (;;) {
				const bytes = await readFile(join(w.server.home, "Budget.exe")).catch(() => Buffer.alloc(0));
				const start = /"start":"([^"]+)"/.exec(bytes.toString("latin1"))?.[1];
				if (bytes.toString("latin1", bytes.length - 8) === "PIAPP001" && start !== before) return start!;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		};
		await b.click('[data-desktop-apps-download="windows"]');
		await b.wait(shown('[data-desktop-apps-handed="windows"]'));
		const first = await saved();
		await b.settled("[data-desktop-apps-handed]");
		await shot(w, "download-desktop-dark");
		await b.click("[data-desktop-apps-again]");
		const second = await saved(first);
		assert.equal(second.split(".").at(-2), first.split(".").at(-2), "the same app");
		assert.equal((await listed(w, w.me)).length, 1);
		await b.click("[data-desktop-apps-another]");
		await b.wait(READY);
		await b.settled("[data-desktop-apps-sheet]");
		await b.click('[data-desktop-apps-download="macos"]');
		await b.wait(shown('[data-desktop-apps-handed="macos"]'));
		await b.wait(says("if it breaks off, get a new one"));
		await b.settled("[data-desktop-apps-handed]");
		await shot(w, "command-desktop-dark");
		const command = await b.evaluate<string>('document.querySelector("[data-desktop-apps-command]").textContent');
		assert.match(
			command,
			/^curl -fsSL 'https:\/\/pi\.example\.test\/x\/badlogic\.desktop-apps\/mac\/[a-z0-9]+\.[\w-]+' \| sh$/,
		);
		assert.ok(await b.evaluate(shown("[data-desktop-apps-copy]")));
	});

	it("says why when it fails, the form as it was", async () => {
		const b = await opened(DESKTOP);
		const { machine, folder } = await makeComputer(w, w.home, "Full PC", "windows");
		await writeFile(join(folder, "behaves"), "refuses");
		await openSheet(b, `/at/w/${w.home}`);
		await b.click(`[data-desktop-apps-computer="${machine}"]`);
		await b.wait(says("The disk is full (C:)."));
		await b.settled("[data-desktop-apps-sheet]");
		await shot(w, "failed-desktop-light");
		assert.equal(await nameOf(b), "Home");
		assert.deepEqual(await listed(w, w.me), []);
		await b.evaluate(
			'(() => { const field = document.querySelector("[data-desktop-apps-name]"); field.focus(); field.select(); document.execCommand("delete"); })()',
		);
		await b.wait(says("Give the app a name."));
		assert.equal(
			await b.evaluate(
				`document.querySelector('[data-desktop-apps-computer="${machine}"]').matches(":disabled, [aria-disabled=true], :has(:disabled)")`,
			),
			true,
		);
	});

	it("says why no other computer can have it on a Pi without an address of its own", async () => {
		const b = await opened(DESKTOP, { hosts: [] });
		await openSheet(b, `/at/w/${w.home}`);
		await b.wait(says("no address of its own"));
		await b.wait(says("No Windows PC or Mac of yours is connected here."));
		await b.settled("[data-desktop-apps-sheet]");
		await shot(w, "no-address-desktop-light");
		assert.equal(
			await b.evaluate(
				`document.querySelector('[data-desktop-apps-download="macos"]').matches(":disabled, [aria-disabled=true], :has(:disabled)")`,
			),
			true,
		);
	});

	it("takes an emoji and an uploaded picture, and refuses a file that is none", async () => {
		const b = await opened(DESKTOP);
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		await openSheet(b, `/at/w/${w.home}`);
		await b.click('[data-desktop-apps-icon="emoji"]');
		await b.type("[data-desktop-apps-emoji] input, input[data-desktop-apps-emoji]", "👨‍👩‍👧");
		await b.wait(
			'document.querySelector("[data-desktop-apps-emoji] input, input[data-desktop-apps-emoji]").value === "👨‍👩‍👧"',
		);
		await shot(w, "sheet-emoji");
		await b.click('[data-desktop-apps-icon="picture"]');
		const upload = (make: string) =>
			b.evaluate(`(async () => {
				const input = document.querySelector("[data-desktop-apps-picture]");
				const files = new DataTransfer();
				files.items.add(await (${make})());
				input.files = files.files;
				input.dispatchEvent(new Event("change", { bubbles: true }));
			})()`);
		await upload('async () => new File(["MZ"], "x.png", { type: "image/png" })');
		await b.wait(says("no picture this browser can read"));
		// A photograph as hard to compress as can be: noise.
		await upload(`async () => {
			const canvas = new OffscreenCanvas(1200, 800);
			const pen = canvas.getContext("2d");
			const pixels = pen.createImageData(1200, 800);
			for (let at = 0; at < pixels.data.length; at += 65536) crypto.getRandomValues(pixels.data.subarray(at, at + 65536));
			for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = 255;
			pen.putImageData(pixels, 0, 0);
			return new File([await canvas.convertToBlob()], "photo.png", { type: "image/png" });
		}`);
		await b.wait('!document.body.innerText.includes("no picture this browser can read")');
		await shot(w, "sheet-picture");
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
	});
});

describe("a computer others use too", () => {
	for (const [name, viewport, colorScheme] of [
		["desktop-light", DESKTOP, "light"],
		["phone-dark", PHONE, "dark"],
	] as const)
		it(`names them and installs after a second yes alone, ${name}; the form stays as it was after Cancel`, async () => {
			const b = await opened(viewport, { colorScheme });
			const pc = await makeComputer(w, w.home, "Office PC", "windows");
			await person(w.server, { name: "Ann", in: [w.home], role: "editor" }, context);
			await person(w.server, { name: "Ben", in: [w.home], role: "editor" }, context);
			await openSheet(b, `/at/w/${w.home}`);
			await b.wait(says("others can use it"));
			await b.type("[data-desktop-apps-name]", " of ours");
			await shot(w, `sheet-shared-${name}`);
			const row = `[data-desktop-apps-computer="${pc.machine}"]`;
			await b.click(row);
			await b.wait(shown('[data-desktop-apps-others="others"]'));
			await b.wait(says("Others can use Office PC"));
			await b.wait(says("Ann, Ben"));
			await shot(w, `others-${name}`);
			assert.equal(await installedIn(pc.folder), undefined);
			await b.click("[data-desktop-apps-no]");
			await b.wait(READY);
			assert.equal(await nameOf(b), "Home of ours");
			await b.settled(row);
			await b.click(row);
			await b.wait(shown("[data-desktop-apps-yes]"));
			// Someone more has the computer by now: the yes was not to them.
			await person(w.server, { name: "Cleo", in: [w.home], role: "editor" }, context);
			await b.settled("[data-desktop-apps-yes]");
			await b.click("[data-desktop-apps-yes]");
			await b.wait(says("Ann, Ben, Cleo"));
			assert.equal(await installedIn(pc.folder), undefined);
			await b.settled("[data-desktop-apps-yes]");
			await b.click("[data-desktop-apps-yes]");
			await b.wait(shown('[data-desktop-apps-handed="installed"]'));
			assert.equal((await installedIn(pc.folder)).name, "Home of ours");
		});

	it("says in one line that only the person's own agents get at it, and asks nothing", async () => {
		const b = await opened(DESKTOP);
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		await openSheet(b, `/at/w/${w.home}`);
		await b.wait(shown("[data-desktop-apps-agents]"));
		await b.wait(says("Your agents that work there"));
		await shot(w, "sheet-agents-desktop-light");
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
	});
});

describe("on a phone", () => {
	for (const colorScheme of ["light", "dark"] as const) {
		it(`fits, ${colorScheme}; Back closes it`, async () => {
			const b = await opened(PHONE, { colorScheme });
			await makeComputer(w, w.home, "Desk PC", "windows");
			const thing = await makeDocument(w, w.home, "A budget for the kitchen and the garden, with a long name");
			await openSheet(b, `/at/w/${w.home}/t/${thing}`);
			await shot(w, `sheet-phone-${colorScheme}`);
			assert.equal(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			await b.evaluate('document.querySelector("[data-desktop-apps-download=windows]").scrollIntoView()');
			await b.click('[data-desktop-apps-download="macos"]');
			await b.wait(shown('[data-desktop-apps-handed="macos"]'));
			await b.settled("[data-desktop-apps-handed]");
			await shot(w, `command-phone-${colorScheme}`);
			await b.back();
			await b.wait('document.querySelector("[data-desktop-apps-sheet]") === null');
		});
	}

	it("opens from a row's menu in the rail, for the row it is on", async () => {
		const b = await opened(PHONE);
		const session = await w.server.host.root(async (ctx) => {
			const args = { workspace: w.home, name: "Errands", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		await w.page.open(`/at/w/${w.home}`);
		await b.wait(shown("[data-title-bar] button"));
		await b.settled("[data-title-bar] button");
		await b.click("[data-title-bar] button");
		const row = `[data-coding-row="${session}"]`;
		await b.wait(shown(row));
		await b.settled(row);
		await b.evaluate(`document.querySelector('${row}').parentElement.querySelector("[data-coding-more]").click()`);
		const item = '[data-coding-action="badlogic.desktop-apps.install"]';
		await b.wait(shown(item));
		await b.settled(item);
		await shot(w, "rail-menu-phone-light");
		await b.click(`${item} button, button${item}`);
		await b.wait(READY);
		assert.equal(await nameOf(b), "Errands");
		await b.back();
		await b.wait('document.querySelector("[data-desktop-apps-sheet]") === null');
	});
});

describe("a computer that goes away after the list was read", () => {
	for (const [name, language, viewport, colorScheme, words] of [
		["phone-dark", "en-US", PHONE, "dark", "Away PC can't be reached right now. It has to be on and connected"],
		["german-desktop-light", "de-AT", DESKTOP, "light", "Away PC ist gerade nicht erreichbar"],
	] as const)
		it(`is said to be away and turns grey, then comes back by itself: ${name}`, async () => {
			const b = await opened(viewport, { colorScheme });
			const userAgent = await b.evaluate<string>("navigator.userAgent");
			await b.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: language });
			const pc = await makeComputer(w, w.home, "Away PC", "windows");
			const other = await makeComputer(w, w.home, "Other PC", "windows");
			const phone = await makeComputer(w, w.home, "A phone", "linux");
			await openSheet(b, `/at/w/${w.home}`);
			for (const { folder } of [pc, phone]) await writeFile(join(folder, "gone"), "radius: refused (unreachable)");
			const row = (of: { machine: string }) => `[data-desktop-apps-computer="${of.machine}"]`;
			const isOff = (of: { machine: string }) =>
				`document.querySelector('${row(of)}').matches(":disabled, [aria-disabled=true], :has(:disabled)")`;
			assert.equal(await b.evaluate(isOff(pc)), false);
			await b.click(row(pc));
			await b.wait(says(words));
			await b.wait(isOff(pc));
			await b.wait(`document.querySelector('${row(pc)}').innerText.includes("Offline")`);
			assert.equal(await b.evaluate(says("radius")), false, "no word of the connection");
			assert.equal(await b.evaluate(isOff(other)), false);
			assert.equal(await b.evaluate(`document.querySelector('${row(phone)}') === null`), true);
			assert.equal(
				await b.evaluate(`(() => {
					const said = [...document.querySelectorAll("[data-desktop-apps-sheet] *")].findLast((e) => e.innerText?.includes(${JSON.stringify(words)}));
					const { top, bottom } = said.getBoundingClientRect();
					return top >= 0 && bottom <= innerHeight;
				})()`),
				true,
				"in sight of who pressed",
			);
			await shot(w, `away-${name}`);
			await rm(join(pc.folder, "gone"));
			await b.wait(`!(${isOff(pc)})`);
			await b.settled(row(pc));
			await b.click(row(pc));
			await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		});
});

describe("a session with things in it, on a phone", () => {
	it("shows each as a row of its own, the session chosen and nothing cut; a press chooses, and long ones open", async () => {
		const b = await opened(PHONE);
		const session = await w.server.host.root(async (ctx) => {
			const args = { workspace: w.home, name: "Plan the garden for next spring, all of it", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		const names = ["Beds", "A calendar of what is sown when", "Seeds", "Water", "Costs"];
		const things: string[] = [];
		for (const name of names) things.push(await makeDocument(w, session, name));
		await openSheet(b, `/at/w/${session}`);
		await b.wait(shown("[data-desktop-apps-choices]"));
		const choices = () =>
			b.evaluate<string[]>(
				'[...document.querySelectorAll("[data-desktop-apps-choice]")].map((row) => row.dataset.desktopAppsChoice)',
			);
		assert.equal((await choices()).length, 3);
		assert.equal((await choices())[0], "", "the session first, as nothing else was chosen");
		await b.wait(says("3 more"));
		await shot(w, "choices-phone-light");
		await b.click("[data-desktop-apps-more]");
		await b.wait('document.querySelector("[data-desktop-apps-more]") === null');
		assert.deepEqual((await choices()).toSorted(), ["", ...things].toSorted());
		const last = `[data-desktop-apps-choice="${(await choices()).at(-1)}"]`;
		const name = names[things.indexOf((await choices()).at(-1)!)];
		await b.click(last);
		await b.wait(`document.querySelector("[data-desktop-apps-name]").value === ${JSON.stringify(name)}`);
		assert.equal(
			await b.evaluate(`document.querySelector('${last}') !== null`),
			true,
			"what was chosen stays in sight",
		);
		await shot(w, "choices-all-phone-light");
	});

	it("starts with the one in view, right after the session; without things there is nothing to choose", async () => {
		const b = await opened(PHONE, { colorScheme: "dark" });
		const session = await w.server.host.root(async (ctx) => {
			const args = { workspace: w.home, name: "Errands", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		await openSheet(b, `/at/w/${session}`);
		assert.equal(await b.evaluate('document.querySelector("[data-desktop-apps-choices]") === null'), true);
		const things: string[] = [];
		for (const name of ["One", "Two", "Three", "Four", "Five"]) things.push(await makeDocument(w, session, name));
		const inView = things.at(-1)!;
		await openSheet(b, `/at/w/${session}/-/~thing/${inView}?app=pi.coding.app`);
		await b.wait('document.querySelector("[data-desktop-apps-name]")?.value === "Five"');
		const rows = await b.evaluate<string[]>(
			'[...document.querySelectorAll("[data-desktop-apps-choice]")].map((row) => row.dataset.desktopAppsChoice)',
		);
		assert.deepEqual(rows.slice(0, 2), ["", inView]);
		await shot(w, "choices-in-view-phone-dark");
	});
});

describe("where it is asked for", () => {
	it("in the menu of a tab exactly where this Pi has one, whatever contracts the plugin is built with", async () => {
		await opened(DESKTOP);
		assert.equal(TabMenuActions !== undefined, "TabMenuActions" in layout);
	});

	const ROW = 'document.querySelector("[data-desktop-apps-install]")';

	it("nowhere on an open page, nor in Share and Settings where a tab has a menu", async () => {
		const b = await opened(DESKTOP);
		const thing = await makeDocument(w, w.home, "Budget");
		await openSheet(b, `/at/w/${w.home}/t/${thing}`);
		assert.equal(await nameOf(b), "Budget", "the command is for what the page shows");
		assert.equal(await b.evaluate(ROW), null);
		// Settings draws what Share does.
		await w.page.open(`/at/w/${w.home}/t/${thing}/settings`);
		await b.wait(says("People with access"));
		await b.settled("[data-things-settings]");
		if (TabMenuActions !== undefined) {
			await shot(w, "settings-no-row");
			assert.equal(await b.evaluate(ROW), null);
			return;
		}
		assert.ok(await comes(b, shown(`[data-desktop-apps-install="${thing}"]`)), "the row is there");
		await b.settled("[data-desktop-apps-install]");
		await b.click("[data-desktop-apps-install]");
		await b.wait(READY);
		assert.equal(await nameOf(b), "Budget");
	});

	it("on a phone by ☰ and Search, for a thing in a session on its own page", async () => {
		const b = await opened(PHONE);
		const session = await w.server.host.root(async (ctx) => {
			const args = { workspace: w.home, name: "Errands", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		const list = await makeDocument(w, session, "Shopping list");
		await w.page.open(`/at/w/${session}/t/${list}`);
		await b.wait(shown("[data-title-bar] button"));
		await b.settled("[data-title-bar] button");
		await b.click("[data-title-bar] button");
		const pressed = (selector: string, text: string) =>
			`(() => { const it = [...document.querySelectorAll(${JSON.stringify(selector)})].find((each) => each.checkVisibility() && each.textContent.trim() === ${JSON.stringify(text)}); it?.click(); return it !== undefined; })()`;
		await b.wait(pressed("button", "Search"));
		await b.wait(pressed("[role=option]", "Install as app"));
		await b.wait(READY);
		assert.equal(await nameOf(b), "Shopping list");
	});

	it("not in the Settings an app's own window shows", async () => {
		const b = await opened(DESKTOP);
		const thing = await makeDocument(w, w.home, "Budget");
		await w.page.open(`/at/w/${w.home}/t/${thing}/-/~settings?app=badlogic.desktop-apps.window`);
		await b.wait(shown("[data-things-settings]"));
		await b.wait(says("People with access"));
		assert.equal(await b.evaluate('document.querySelector("[data-desktop-apps-install]")'), null);
	});
});

describe("which things it is offered for", () => {
	it("those with a view to open, not what sets up how others work: in the sidebar and the command menu", async () => {
		const b = await opened(DESKTOP);
		const plan = await makeDocument(w, w.home, "Plan");
		const rules = await w.server.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					InstructionsKind,
					{ workspace: w.home, name: "House rules", input: { text: "Be brief." }, by: BY },
					ctx,
				),
			context,
		);
		const item = '[data-coding-action="badlogic.desktop-apps.install"]';
		for (const [thing, isOffered] of [
			[plan, true],
			[rules.thing, false],
		] as const) {
			await w.page.open(`/at/w/${w.home}?app=pi.coding.app`);
			const row = `[data-coding-thing="${thing}"]`;
			// Settings things show once the switch below the sidebar says all.
			const all = `(() => { const at = document.querySelector("[data-coding-things-switch]"); if (at?.dataset.codingThingsSwitch === "all") return true; at?.click(); return false; })()`;
			await b.wait(all);
			await b.wait(shown(row));
			await b.settled(row);
			await b.evaluate(`document.querySelector('${row}').parentElement.querySelector("[data-coding-more]").click()`);
			await b.wait(shown("[data-coding-action]"));
			await b.settled("[data-coding-action]");
			await shot(w, `offered-${isOffered}`);
			assert.equal(await b.evaluate(`document.querySelector('${item}') !== null`), isOffered);
		}
		await w.page.open(`/at/w/${w.home}/t/${rules.thing}/settings`);
		await b.wait(says("House rules"));
		for (const type of ["keyDown", "keyUp"])
			await b.call("Input.dispatchKeyEvent", {
				...{ type, modifiers: 2, key: "k", code: "KeyK", windowsVirtualKeyCode: 75 },
			});
		await b.wait('document.activeElement?.tagName === "INPUT"');
		await b.call("Input.insertText", { text: "Open settings" });
		await b.wait(
			`[...document.querySelectorAll("[role=option]")].some((each) => each.textContent.includes("Open settings"))`,
		);
		await b.evaluate("document.activeElement.select()");
		await b.call("Input.insertText", { text: "Install as" });
		await b.wait(
			`![...document.querySelectorAll("[role=option]")].some((each) => each.textContent.includes("Open settings"))`,
		);
		const found = `[...document.querySelectorAll("[role=option]")].some((each) => each.textContent.trim() === "Install as app")`;
		assert.equal(await b.evaluate(found), false);
	});
});

describe("inside a session", () => {
	it("offers the session and what is in it, the one in view first", async () => {
		const b = await opened(DESKTOP);
		const session = await w.server.host.root(async (ctx) => {
			const args = { workspace: w.home, name: "Errands", input: {}, by: BY };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		}, context);
		const list = await makeDocument(w, session, "Shopping list");
		await makeDocument(w, session, "Another");
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		await openSheet(b, `/at/w/${session}/-/~thing/${list}?app=pi.coding.app`);
		assert.equal(await nameOf(b), "Shopping list");
		await shot(w, "sheet-session-desktop-light");
		await b.click("[data-desktop-apps-what] button");
		await b.wait(says("Errands, all of it"));
		await b.evaluate(
			`[...document.querySelectorAll("[role=option], [role=menuitemradio], [role=menuitem], [role=radio]")].find((each) => each.textContent.includes("all of it")).click()`,
		);
		await b.wait('document.querySelector("[data-desktop-apps-name]")?.value === "Errands"');
		await b.wait(READY);
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		assert.match((await installedIn(pc.folder)).url, new RegExp(`/at/w/${session}\\?app=`));
	});
});

/** Opens the menu of the tab named `title`: a right click on it, on a phone its row's ⋯ in the list of tabs. */
async function tabMenu(b: Browser, isPhone: boolean, title: string): Promise<void> {
	if (isPhone) {
		await b.wait(shown("[data-pane-group-menu]"));
		await b.settled("[data-pane-group-menu]");
		await b.click("[data-pane-group-menu]");
		const row = `[...document.querySelectorAll("[data-pane-menu] [data-pane-pick]")].find((each) => each.textContent.includes(${JSON.stringify(title)}))`;
		await b.wait(`${row} !== undefined`);
		await b.settled("[data-pane-menu]");
		const pane = await b.evaluate<string>(`${row}.dataset.panePick`);
		await b.click(`[data-tab-menu-open="${pane}"]`);
		return;
	}
	const tab = `[...document.querySelectorAll("[data-pane-tab]")].find((each) => each.textContent.includes(${JSON.stringify(title)}))`;
	await b.wait(`${tab} !== undefined`);
	const [x, y] = await b.evaluate<[number, number]>(
		`(() => { const r = ${tab}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
	);
	for (const type of ["mousePressed", "mouseReleased"])
		await b.call("Input.dispatchMouseEvent", { type, x, y, button: "right", clickCount: 1 });
}

describe("a tab's own menu", () => {
	const only = { skip: TabMenuActions === undefined ? "this Pi has no TabMenuActions yet: 1.12.0 doesn't" : false };
	const ITEM = '[data-tab-action="badlogic.desktop-apps.install"]';

	for (const [name, viewport] of [
		["by a right click on a desktop", DESKTOP],
		["by its row's menu on a phone", PHONE],
	] as const)
		it(`installs what that tab shows, not the one in use: ${name}`, only, async () => {
			const b = await opened(viewport);
			const session = await w.server.host.root(async (ctx) => {
				const args = { workspace: w.home, name: "Errands", input: {}, by: BY };
				return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
			}, context);
			const list = await makeDocument(w, session, "Shopping list");
			const other = await makeDocument(w, session, "Another");
			for (const thing of [list, other]) {
				await w.page.open(`/at/w/${session}/-/~thing/${thing}?app=pi.coding.app`);
				await b.wait(says(thing === list ? "Shopping list" : "Another"));
			}
			await tabMenu(b, viewport.phone, "Shopping list");
			await b.wait(shown(ITEM));
			await b.settled(ITEM);
			await shot(w, `tab-menu-${viewport.phone ? "phone" : "desktop"}`);
			await b.click(ITEM);
			await b.wait(READY);
			await b.settled("[data-desktop-apps-sheet]");
			assert.equal(await nameOf(b), "Shopping list");
			assert.equal(await b.evaluate(`document.querySelector('${ITEM}')`), null, "its menu is closed");
		});
});

describe("the list", () => {
	it("is on a phone too, and gives a signed-out app a new sign-in", async () => {
		const b = await opened(PHONE, { colorScheme: "dark" });
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		await openSheet(b, `/at/w/${w.home}`);
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		const { id } = await installedIn(pc.folder);
		const { AppsStore } = await import("../store.ts");
		await w.server.host.root(
			async (ctx) =>
				(await ctx.get(AppsStore, {})).link(
					{
						app: id,
						link: { hash: "0".repeat(64), madeAt: 1 as never, until: 1 as never },
						origin: "https://x.test",
					},
					ctx,
				),
			context,
		);
		await b.click("[data-desktop-apps-mine]");
		await b.wait(shown(`[data-desktop-apps-state="stateLate"]`));
		await b.settled(`[data-desktop-apps-app="${id}"]`);
		await shot(w, "apps-phone-dark");
		const isWhole = await b.evaluate(`(() => {
			const button = document.querySelector('[data-desktop-apps-renew="${id}"]');
			const { left, right, top, height } = button.getBoundingClientRect();
			return [left + 3, right - 3].every((x) => button.contains(document.elementFromPoint(x, top + height / 2)));
		})()`);
		assert.equal(isWhole, true, "a long line beside it takes nothing of its button");
		await b.click(`[data-desktop-apps-renew="${id}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		await b.wait(shown(`[data-desktop-apps-state="stateWaiting"]`));
		await b.settled("[data-desktop-apps-handed]");
		await shot(w, "apps-renewed-phone-dark");
	});
});

describe("the list, of apps on other computers", () => {
	it("says when each was last opened, how one is removed there, and how after Remove", async () => {
		const b = await opened(DESKTOP);
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		const args = { workspace: w.home, icon: ICON };
		const apps = await mineSignedIn(w, w.me, async (apps, ctx) => {
			const near = await apps.install({ ...args, name: "On the desk", machine: pc.machine }, ctx);
			const mac = await apps.download({ ...args, name: "On a Mac", system: "macos" }, ctx);
			assert.ok(near.kind === "installed" && mac.kind === "macos");
			return { near: near.app, mac: mac.app, path: new URL(/'([^']+)'/.exec(mac.command)![1]!).pathname };
		});
		const lines = () =>
			b.evaluate<string[]>(
				'[...document.querySelectorAll("[data-desktop-apps-how]")].map((line) => line.dataset.desktopAppsHow)',
			);
		await w.page.open(`/w/${w.home}?modal=pi.chrome.me/desktop-apps`);
		await b.wait(shown(`[data-desktop-apps-app="${apps.mac}"]`));
		assert.deepEqual(await lines(), ["macos"], "the Pi itself removes the one on the desk");
		const { token } = startOf((await installedIn(pc.folder)).start);
		assert.equal((await redeem(w, token)).status, 200);
		await b.wait(shown(`[data-desktop-apps-app="${apps.near}"][data-desktop-apps-state="stateIn"]`));
		await b.wait(says("last opened"));
		const start = startIn(await (await request(w, apps.path)).text())!;
		await b.wait(shown(`[data-desktop-apps-app="${apps.mac}"][data-desktop-apps-state="stateWaiting"]`));
		assert.equal((await redeem(w, start)).status, 200);
		await b.wait(shown(`[data-desktop-apps-app="${apps.mac}"][data-desktop-apps-state="stateIn"]`));
		await shot(w, "apps-elsewhere-desktop-light");
		await b.settled(`[data-desktop-apps-remove="${apps.mac}"]`);
		await b.click(`[data-desktop-apps-remove="${apps.mac}"]`);
		await b.wait(shown("[data-things-confirm-go]"));
		await b.settled("[data-things-confirm-go]");
		await shot(w, "apps-remove-elsewhere-desktop-light");
		await b.click("[data-things-confirm-go]");
		await b.wait(`document.querySelector('[data-desktop-apps-app="${apps.mac}"]') === null`);
		await b.wait(says("to the Trash"));
		assert.deepEqual(await lines(), []);
	});
});

describe("the list, with a computer others use by now", () => {
	it("asks before a new sign-in, and says of an app never opened in time that it is to be installed again", async () => {
		const b = await opened(DESKTOP);
		const pc = await makeComputer(w, w.home, "Desk PC", "windows");
		await openSheet(b, `/at/w/${w.home}`);
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		const { id } = await installedIn(pc.folder);
		const { AppsStore } = await import("../store.ts");
		const link = { hash: "0".repeat(64), madeAt: 1 as never, until: 1 as never };
		const runsOut = (isBare: boolean) =>
			w.server.host.root(async (ctx) => {
				const store = await ctx.get(AppsStore, {});
				await store.link({ app: id, link, origin: "https://x.test" }, ctx);
				if (isBare) await store.bare({ apps: [id] }, ctx);
			}, context);
		await runsOut(false);
		await person(w.server, { name: "Ann", in: [w.home], role: "editor" }, context);
		await b.click("[data-desktop-apps-mine]");
		await b.wait(shown(`[data-desktop-apps-renew="${id}"]`));
		await b.settled(`[data-desktop-apps-app="${id}"]`);
		await b.click(`[data-desktop-apps-renew="${id}"]`);
		await b.wait(shown('[data-desktop-apps-others="others"]'));
		await b.settled("[data-desktop-apps-yes]");
		await shot(w, "apps-others-desktop-light");
		await b.click("[data-desktop-apps-yes]");
		await b.wait(shown('[data-desktop-apps-handed="installed"]'));
		await runsOut(true);
		await b.wait(shown('[data-desktop-apps-state="stateLate"]'));
		await b.wait(`document.querySelector('[data-desktop-apps-renew="${id}"]') === null`);
		await shot(w, "apps-late-desktop-light");
	});
});

describe("in German", () => {
	it("speaks it in the sheet, the bar, the list, the window and the pages of nobody signed in", async () => {
		const b = await opened(DESKTOP);
		const userAgent = await b.evaluate<string>("navigator.userAgent");
		await b.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "de-AT" });
		const pc = await makeComputer(w, w.home, "Büro-PC", "windows");
		const thing = await makeDocument(w, w.home, "Haushalt");
		await openSheet(b, `/at/w/${w.home}/t/${thing}`);
		await b.wait(says("Als App installieren"));
		await b.wait(says("Ein anderer Computer"));
		await shot(w, "sheet-german-desktop-light");
		await person(w.server, { name: "Ann", in: [w.home], role: "editor" }, context);
		await b.click(`[data-desktop-apps-computer="${pc.machine}"]`);
		await b.wait(says("Andere können Büro-PC benutzen"));
		await b.settled("[data-desktop-apps-yes]");
		await shot(w, "others-german-desktop-light");
		await b.click("[data-desktop-apps-yes]");
		await b.wait(says("Auf Büro-PC installiert"));
		await shot(w, "installed-german-desktop-light");
		await w.page.open(`/at/w/${w.home}/t/00000000-0000-7000-8000-000000000000?app=badlogic.desktop-apps.window`);
		await b.wait(says("Das gibt es hier nicht mehr"));
		await w.page.open("/_pi-roam/sign-in/desktop-app/#none.none");
		await b.wait(says("Die Anmeldung dieser App wurde schon benutzt"));
		await b.evaluate("localStorage.clear()");
		await w.page.open(`/at/w/${w.home}?app=badlogic.desktop-apps.window`);
		await b.wait(says("Diese App ist abgemeldet"));
	});
});
