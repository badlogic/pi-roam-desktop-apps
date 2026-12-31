// An app on an iPhone's home screen. No store and no file: Safari makes one from a page with a web app manifest. It has
// storage of its own there, so it signs in by itself once: its address carries a start (docs/design.md, "Phones").
//
// The page here holds nothing: what an app is called, its icon and its start are answered to whoever has its key, which a
// QR code or a press on the phone brings in the address's fragment. The manifest is put together on the phone, so no
// start ever lies in one that a server sends.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { hostOrigin } from "./address.ts";
import { windowPath } from "./contract.ts";
import { isFetchable } from "./downloads.ts";
import { isPhone, PHONE_PATH } from "./own.ts";
import { PHONE_STYLES, phonePage } from "./phone-page.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { appKey, newLink } from "./sign-in.ts";
import { AppsStore } from "./store.ts";
import { targetOf } from "./targets.ts";

/** Serves the phones' pages and what they ask, on `host`. */
export function servePhone(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, desktopAppsPlugin.id("phone"), (self) => {
		const router = self.registry(Http);
		const addresses = self.registry(PublicAddresses);
		const originOf = (request: HttpRequest) =>
			hostOrigin({
				admitted: request.origin,
				hosts: router.value.hosts,
				hosted: addresses.value.find((address) => address.kind === "host")?.origin,
			});
		self.contribute(Http, {
			routes: {
				[`GET ${PHONE_PATH}`]: {
					public: true,
					page: true,
					handler: async ({ nonce }) => page(phonePage(nonce), nonce),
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
					handler: (request, ctx) => data(request, originOf(request), ctx),
				},
			},
		});
	});
}

const NO_STORE = { "Cache-Control": "no-store" } as const;
const REFUSED: HttpResponse = { kind: "json", status: 403, value: {}, headers: NO_STORE };

/** A page of this plugin's own: plain script, a manifest and pictures made on the page. */
function page(body: string, nonce: string): HttpResponse {
	const policy = [
		"default-src 'none'",
		`script-src 'nonce-${nonce}'`,
		"style-src 'self'",
		"font-src 'self'",
		"img-src 'self' data:",
		"manifest-src data:",
		"connect-src 'self'",
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
	].join("; ");
	return { kind: "html", body, headers: { ...NO_STORE, "Content-Security-Policy": policy } };
}

/**
 * What a phone puts on its home screen, for whoever has the app's key, which is used up by it, or the start that key
 * brought: that one still signs in after it.
 */
async function data(request: HttpRequest, origin: string | undefined, ctx: Ctx): Promise<HttpResponse> {
	const body = (await request.json(4096)) as { readonly token?: unknown } | null;
	const key = appKey(body?.token);
	if (key === undefined) return REFUSED;
	const store = await ctx.get(AppsStore, {});
	let start = key.secret;
	let app = await store.linked(key, ctx);
	if (app === null) {
		app = await store.keyed(key, ctx);
		if (app === null || !isPhone(app.system) || !(await isFetchable(app, ctx))) return REFUSED;
		if (origin === undefined) return { kind: "json", status: 409, value: {}, headers: NO_STORE };
		const made = newLink("download");
		start = made.secret;
		if (!(await store.fetched({ ...key, link: made.link, origin, system: "ios" }, ctx))) return REFUSED;
	}
	if (!isPhone(app.system)) return REFUSED;
	const pictures = await store.icon({ app: app.app }, ctx);
	const icon = (size: number) =>
		`data:image/png;base64,${Buffer.from(pictures.find((each) => each.size === size)?.png ?? []).toString("base64")}`;
	return {
		kind: "json",
		value: {
			...{ app: app.app, name: app.name, start: `${app.app}.${start}`, open: windowPath(targetOf(app)) },
			...{ small: icon(256), large: icon(512) },
		},
		headers: NO_STORE,
	};
}
