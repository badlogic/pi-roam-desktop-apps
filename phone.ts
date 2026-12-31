// An app on a phone's home screen. No store and no file: the phone's browser makes one from a page with a web app
// manifest. What differs by system decides the rest (docs/design.md, "Phones"):
//
// - An iPhone's home screen app has storage of its own, so it signs in by itself once: its address carries a start.
// - Chrome on Android shares its storage with the apps it installs, and takes every address below an installed app for a
//   part of it. So each app has a narrow scope of its own here, and shows its window in a frame; and beside Pi's own
//   app, whose scope is the whole Pi, it has to be at another host name of the Pi.
//
// The pages here hold nothing: what an app is called, its icon and its start are answered to whoever has its key, which a
// QR code or a press on the phone brings in the address's fragment. The manifest is put together on the phone, so no
// start ever lies in one that a server sends.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, PublicAddresses, Things } from "@earendil-works/pi-roam/v1/server";
import { hostOrigin, otherOrigins } from "./address.ts";
import { APP_ID } from "./app-file.ts";
import { WindowApp, windowPath } from "./contract.ts";
import { isFetchable } from "./downloads.ts";
import { type AppId, isPhone, PHONE_PATH } from "./own.ts";
import { PHONE_STYLES, phonePage, phoneShell } from "./phone-page.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { appKey, newLink, signedInApp } from "./sign-in.ts";
import { AppsStore } from "./store.ts";
import { mayRead, targetOf } from "./targets.ts";

/** Serves the phones' pages and what they ask, on `host`. */
export function servePhone(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, desktopAppsPlugin.id("phone"), (self) => {
		const router = self.registry(Http);
		const addresses = self.registry(PublicAddresses);
		const originsOf = (request: HttpRequest) => {
			const { hosts } = router.value;
			const hosted = addresses.value.find((address) => address.kind === "host")?.origin;
			const here = hostOrigin({ admitted: request.origin, hosts, hosted });
			return { here, others: otherOrigins(hosts, here) };
		};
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
				[`GET ${PHONE_PATH}/app/:app`]: {
					...{ public: true, page: true },
					handler: async ({ nonce, params }) =>
						APP_ID.test(params.app ?? "")
							? page(phoneShell(nonce, params.app as AppId), nonce)
							: { kind: "error", status: 404 },
				},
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
					handler: (request, ctx) => data(request, originsOf(request), ctx),
				},
				[`POST ${PHONE_PATH}/open`]: { public: true, handler: open },
				[`GET ${PHONE_PATH}/here`]: { ...{ public: true, crossSite: true }, handler: here },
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
		// Another host name of this Pi, asked to prove that it is one before anything is brought there.
		"connect-src 'self' https:",
		"frame-src 'self'",
		"worker-src 'self'",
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
	if (!isFramed || isWindow(request)) return response;
	const names = Object.keys(response.headers ?? {}).map((name) => name.toLowerCase());
	return names.includes("content-security-policy") ? response : { kind: "error", status: 403 };
}

/** Whether the window's page is asked. */
function isWindow({ path, query }: HttpRequest): boolean {
	return /^\/(?:at\/)?w\//.test(path) && query.get("app") === WindowApp;
}

/**
 * What a phone puts on its home screen, for whoever has the app's key, which is used up by it, or the start that key
 * brought: that one still signs in after it.
 */
async function data(
	request: HttpRequest,
	{ here, others }: { readonly here: string | undefined; readonly others: readonly string[] },
	ctx: Ctx,
): Promise<HttpResponse> {
	const body = (await request.json(4096)) as { readonly token?: unknown; readonly system?: unknown } | null;
	const key = appKey(body?.token);
	const system = body?.system === "ios" || body?.system === "android" ? body.system : undefined;
	if (key === undefined || system === undefined) return REFUSED;
	const store = await ctx.get(AppsStore, {});
	let start = key.secret;
	let app = await store.linked(key, ctx);
	if (app === null) {
		app = await store.keyed(key, ctx);
		if (app === null || !isPhone(app.system) || !(await isFetchable(app, ctx))) return REFUSED;
		if (here === undefined) return { kind: "json", status: 409, value: {}, headers: NO_STORE };
		const made = newLink("download");
		start = made.secret;
		if (!(await store.fetched({ ...key, link: made.link, origin: here, system }, ctx))) return REFUSED;
	}
	if (!isPhone(app.system)) return REFUSED;
	const pictures = await store.icon({ app: app.app }, ctx);
	const icon = (size: number) =>
		`data:image/png;base64,${Buffer.from(pictures.find((each) => each.size === size)?.png ?? []).toString("base64")}`;
	return {
		kind: "json",
		value: {
			...{ app: app.app, name: app.name, start: `${app.app}.${start}`, open: windowPath(targetOf(app)) },
			...{ small: icon(256), large: icon(512), others: [...others] },
		},
		headers: NO_STORE,
	};
}

/**
 * Lets an app open with the sign-in its browser has: that of the app's person, in a browser of theirs. An app that was
 * removed opens nothing there either, though the browser stays signed in.
 */
async function open(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const body = (await request.json(4096)) as { readonly app?: unknown } | null;
	const id = body?.app;
	if (typeof id !== "string" || !APP_ID.test(id)) return REFUSED;
	const store = await ctx.get(AppsStore, {});
	const app = await store.one({ app: id as AppId }, ctx);
	const says = (state: "removed" | "signIn" | "other"): HttpResponse => ({
		...{ kind: "json", value: { state }, headers: NO_STORE },
	});
	if (app === null) return says("removed");
	const me = ctx.principal as PiRoamPrincipal | undefined;
	if (me?.kind !== "person") return says("signIn");
	if (me.person !== app.person) return says("other");
	// Another app's sign-in is that app's alone.
	const own = await signedInApp(ctx);
	if (own !== undefined && own.app !== app.app) return says("signIn");
	if (!(await mayRead(await ctx.get(Things, {}), app.person, targetOf(app), ctx))) return says("removed");
	if (own === undefined) await store.shared({ app: app.app }, ctx);
	return { kind: "json", value: { open: windowPath(targetOf(app)), name: app.name }, headers: NO_STORE };
}

/** Proves to a page at one host name of this Pi that another one is this Pi: only it knows the hash of the app's start. */
async function here(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const [app, nonce] = [request.query.get("app") ?? "", request.query.get("nonce") ?? ""];
	const isAsked = APP_ID.test(app) && /^[0-9a-f]{32}$/.test(nonce);
	const proof = isAsked ? await (await ctx.get(AppsStore, {})).proof({ app: app as AppId, nonce }, ctx) : null;
	return { kind: "json", value: { proof }, headers: { ...NO_STORE, "Access-Control-Allow-Origin": "*" } };
}
