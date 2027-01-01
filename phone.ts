// An app on a phone's home screen. No store and no file: the phone's browser makes one from a page with a web app
// manifest. What differs by system decides the rest (docs/design.md, "Phones"):
//
// - An iPhone's home screen app has storage of its own, so it signs in by itself once: its address carries a start.
// - On Android it shares its browser's storage. Where that is signed in as the app's person, the app needs no sign-in of
//   its own, and nothing of it stays here; else it has a start as well. Chrome takes every address below an installed app
//   for a part of it, so each app has a narrow scope of its own here and shows its window in a frame (`phone-shell.ts`).
//
// The pages here hold nothing: what an app is called, its icon and its start are answered to whoever has its key, which a
// QR code or a press on the phone brings in the address's fragment. The manifest is put together on the phone, so no
// start ever lies in one that a server sends.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import { APP_ID } from "./app-file.ts";
import { WindowApp, windowPath } from "./contract.ts";
import { isFetchable } from "./downloads.ts";
import { type AppId, isPhone, PHONE_PATH } from "./own.ts";
import { PHONE_STYLES, phonePage } from "./phone-page.ts";
import { PHONE_SHELL_PATH, phoneShell } from "./phone-shell.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { appKey, DESKTOP_APP, newLink, signedInApp } from "./sign-in.ts";
import { AppsStore, type StoredApp } from "./store.ts";
import { targetOf } from "./targets.ts";

/** Serves the phones' pages and what they ask, on `host`. */
export function servePhone(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, desktopAppsPlugin.id("phone"), (self) => {
		self.contribute(Http, {
			// The window alone may be framed, by the Pi's own pages alone: `window-frame` refuses every other page to a frame.
			framers: ["'self'"],
			wraps: [{ name: "window-frame", phase: "headers", scope: "all", wrap: onlyWindowFramed }],
			routes: {
				[`GET ${PHONE_PATH}`]: {
					public: true,
					page: true,
					handler: async ({ nonce }) => page(phonePage(nonce), nonce),
				},
				[`GET ${PHONE_SHELL_PATH}/:app/`]: {
					public: true,
					page: true,
					handler: async ({ nonce, params }) =>
						APP_ID.test(params.app ?? "")
							? page(phoneShell(nonce, params.app as AppId), nonce)
							: { kind: "error", status: 404 },
				},
				[`POST ${PHONE_PATH}/shared`]: { public: true, handler: shared },
				[`GET ${PHONE_PATH}/page.css`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "text/css; charset=utf-8",
						size: PHONE_STYLES.length,
						inline: true,
						read: async (offset, length) => PHONE_STYLES.subarray(offset, offset + length),
					}),
				},
				[`POST ${PHONE_PATH}/data`]: {
					public: true,
					handler: data,
				},
			},
		});
	});
}

const NO_STORE = { "Cache-Control": "no-store" } as const;
const REFUSED: HttpResponse = { kind: "json", status: 403, value: {}, headers: NO_STORE };

/** A page of this plugin's own: plain script, a manifest and pictures made on the page, and the window in a frame. */
function page(body: string, nonce: string): HttpResponse {
	const policy = [
		"default-src 'none'",
		`script-src 'nonce-${nonce}'`,
		"style-src 'self'",
		"font-src 'self'",
		"img-src 'self' data:",
		"manifest-src data:",
		"connect-src 'self'",
		"frame-src 'self'",
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
	].join("; ");
	return { kind: "html", body, headers: { ...NO_STORE, "Content-Security-Policy": policy } };
}

const FRAMES: ReadonlySet<string> = new Set(["iframe", "frame", "embed", "object", "fencedframe"]);

/**
 * Refuses every page but the window to a frame on this Pi. The CSP lets the Pi's own origin frame its pages at all,
 * which only its own code is: a widget's frame has an origin of its own, and so have files shown from here. A response
 * with a policy of its own (a widget's frame) says itself who may.
 */
async function onlyWindowFramed(
	request: HttpRequest,
	next: (request: HttpRequest) => Promise<HttpResponse>,
): Promise<HttpResponse> {
	const response = await next(request);
	const isFramed =
		request.framer === undefined &&
		FRAMES.has(request.headers.get("sec-fetch-dest") ?? "") &&
		request.headers.get("sec-fetch-site") !== "cross-site";
	const isWindow = /^\/(?:at\/)?w\//.test(request.path) && request.query.get("app") === WindowApp;
	if (!isFramed || isWindow) return response;
	const names = Object.keys(response.headers ?? {}).map((name) => name.toLowerCase());
	return names.includes("content-security-policy") ? response : { kind: "error", status: 403 };
}

/** Whether the request comes from a browser signed in as `app`'s person themself, not as an app of theirs. */
async function isThemself({ person }: StoredApp, ctx: Ctx): Promise<boolean> {
	const me = ctx.principal as PiRoamPrincipal | undefined;
	return me?.kind === "person" && me.person === person && (await signedInApp(ctx)) === undefined;
}

/** Whether the request comes from a browser signed in as another person than `app`'s. */
function isOther({ person }: StoredApp, ctx: Ctx): boolean {
	const me = ctx.principal as PiRoamPrincipal | undefined;
	return me?.kind === "person" && me.person !== person;
}

/** Forgets `app`, which opens with its browser's sign-in from now on: nothing of it is left to end here. */
async function forget({ app, person }: StoredApp, ctx: Ctx): Promise<void> {
	await (await ctx.get(AppsStore, {})).remove({ app, person }, ctx);
	await (await ctx.get(SignInFlow, {})).revokeIdentity({ provider: DESKTOP_APP, subject: app }, ctx);
}

/** An app on Android opened in a browser its person signed in to themself since: its own sign-in is not needed any more. */
async function shared(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const id = ((await request.json(4096)) as { readonly app?: unknown } | null)?.app;
	if (typeof id !== "string" || !APP_ID.test(id)) return REFUSED;
	const app = await (await ctx.get(AppsStore, {})).one({ app: id as AppId }, ctx);
	if (app === null || !(await isThemself(app, ctx))) return REFUSED;
	await forget(app, ctx);
	return { kind: "json", value: {}, headers: NO_STORE };
}

/**
 * What a phone puts on its home screen, for whoever has the app's key, which is used up by it, or the start that key
 * brought: that one still signs in after it.
 */
async function data(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const body = (await request.json(4096)) as { readonly token?: unknown; readonly system?: unknown } | null;
	const key = appKey(body?.token);
	const system = body?.system;
	if (key === undefined || (system !== "ios" && system !== "android")) return REFUSED;
	const store = await ctx.get(AppsStore, {});
	let start: string | undefined = key.secret;
	let app = await store.linked(key, ctx);
	if (app === null) {
		app = await store.keyed(key, ctx);
		if (app === null || !isPhone(app.system) || !(await isFetchable(app, ctx))) return REFUSED;
		const isOwn = system === "android" && (await isThemself(app, ctx));
		// A browser has one sign-in: an app's own would take another person's place there. The key stays good.
		if (system === "android" && !isOwn && isOther(app, ctx))
			return { kind: "json", status: 409, value: {}, headers: NO_STORE };
		const made = newLink("download");
		start = isOwn ? undefined : made.secret;
		if (!(await store.fetched({ ...key, link: made.link, system }, ctx))) return REFUSED;
	}
	if (!isPhone(app.system)) return REFUSED;
	const pictures = await store.icon({ app: app.app }, ctx);
	const icon = (size: number) =>
		`data:image/png;base64,${Buffer.from(pictures.find((each) => each.size === size)?.png ?? []).toString("base64")}`;
	const value = {
		...{ app: app.app, name: app.name, open: windowPath(targetOf(app)) },
		...{ small: icon(256), large: icon(512) },
		...(start !== undefined && { start: `${app.app}.${start}` }),
	};
	if (start === undefined) await forget(app, ctx);
	return { kind: "json", value, headers: NO_STORE };
}
