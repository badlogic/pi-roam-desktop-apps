// An app's one-time sign-in (the provider `desktop-app`): a link is one app's and signs in the person who installed it,
// once, on the browser that opens it, as a sign-in of its own whose subject is the app. It opens the app's address.
// A link that was used or ran out does nothing, but for a browser that is signed in as that very app already: it goes on
// (the first answer may have been lost on the way).

import { type Ctx, epochNow, epochPlus, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type HttpResponse, hashToken, newToken, People, Things } from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_PREFIX, SignInFlow, type SignInProvider, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { APP_ID } from "./app-file.ts";
import { windowPath } from "./contract.ts";
import { messages } from "./messages.ts";
import type { AppId } from "./own.ts";
import { SIGN_IN_STYLES, signInPage } from "./sign-in-page.ts";
import { AppsStore, type StoredApp } from "./store.ts";
import { mayRead, targetOf } from "./targets.ts";

/** The provider's name, and so its routes' prefix. */
export const DESKTOP_APP = "desktop-app";

const DAY_MS = 24 * 60 * 60_000;

/** How long a link lasts: on a connected computer it lies where the sign-in itself will, a download is easily passed on. */
export const LINK_MS = { connected: 7 * DAY_MS, download: DAY_MS } as const;

/** A new link's secret, and what the store keeps of it. */
export function newLink(lasts: keyof typeof LINK_MS) {
	const secret = newToken();
	return { secret, link: { hash: hashToken(secret), until: epochPlus(epochNow(), LINK_MS[lasts]) } };
}

/** The address that signs app `app` in at `origin`: the secret is in the fragment, which no browser sends. */
export function startAddress(origin: string, app: AppId, secret: string): string {
	return `${origin}${SIGN_IN_PREFIX}${DESKTOP_APP}/#${app}.${secret}`;
}

/** An app and its secret, as a link or a command names them. */
export function appKey(text: unknown): { readonly app: AppId; readonly secret: string } | undefined {
	if (typeof text !== "string" || text.length > 200) return undefined;
	const dot = text.indexOf(".");
	const app = text.slice(0, dot);
	return dot > 0 && APP_ID.test(app) ? { app: app as AppId, secret: text.slice(dot + 1) } : undefined;
}

/** The provider and its routes. */
export const desktopAppProvider: SignInProvider = {
	name: DESKTOP_APP,
	title: messages.message("provider"),
	routes: {
		"GET /": async ({ nonce }) => ({
			kind: "html",
			body: signInPage(`${SIGN_IN_PREFIX}${DESKTOP_APP}/`, nonce),
			headers: { "Cache-Control": "no-store" },
		}),
		"GET /page.css": async () => ({
			kind: "bytes",
			mime: "text/css; charset=utf-8",
			size: SIGN_IN_STYLES.length,
			inline: true,
			read: async (offset, length) => SIGN_IN_STYLES.subarray(offset, offset + length),
		}),
		"POST /": async (request, ctx) => {
			// A trust boundary: anyone may post here.
			const body = (await request.json(4096)) as { readonly token?: unknown } | null;
			const key = appKey(body?.token);
			if (key === undefined) return REFUSED;
			const store = await ctx.get(AppsStore, {});
			const app = await store.redeem(key, ctx);
			const token = app === null ? undefined : await signInApp(app, ctx);
			if (app !== null && token !== undefined) return opens(app, token);
			const own = await store.one({ app: key.app }, ctx);
			return own !== null && (await isSignedInAs(own, ctx)) ? opens(own) : REFUSED;
		},
	},
};

const REFUSED: HttpResponse = { kind: "json", status: 403, value: {}, headers: { "Cache-Control": "no-store" } };

function opens(app: StoredApp, token?: string): HttpResponse {
	const open = windowPath(targetOf(app));
	return {
		kind: "json",
		value: token === undefined ? { open } : { open, token },
		headers: { "Cache-Control": "no-store" },
	};
}

/** Signs in the person of `app` as the app; `undefined` when they, the app or its target went meanwhile. */
export async function signInApp(app: StoredApp, ctx: Ctx): Promise<string | undefined> {
	const { person } = app;
	const named = await (await ctx.get(People, {})).named({ person }, ctx);
	if (named === null || !(await mayRead(await ctx.get(Things, {}), person, targetOf(app), ctx))) return undefined;
	const flow = await ctx.get(SignInFlow, {});
	const identity = { provider: DESKTOP_APP, subject: app.app } as const;
	// An app has one sign-in: a new start ends the one before.
	await flow.revokeIdentity(identity, ctx);
	await flow.identify({ ...identity, person }, ctx);
	const done = await flow.complete(
		{ ...identity, name: named.name, makes: "none", label: `${app.name} (desktop app)`, kind: "browser" },
		ctx,
	);
	if (done.kind !== "signed-in") return undefined;
	// Removed since its link was used up: Remove ended the sign-ins it found, which this one was not among.
	const still = await (await ctx.get(AppsStore, {})).one({ app: app.app }, ctx);
	if (still !== null && !still.gone) return done.issued.token;
	await (await ctx.get(SignIns, {})).revoke({ person, signIn: done.issued.signIn }, ctx);
	return undefined;
}

/** Whether the request comes from a browser signed in as `app`, for its person. */
async function isSignedInAs(app: StoredApp, ctx: Ctx): Promise<boolean> {
	// The server authenticated it (Chord types an HTTP route's principal as any app's).
	const me = ctx.principal as PiRoamPrincipal | undefined;
	if (me?.kind !== "person" || me.person !== app.person || me.signIn === undefined) return false;
	const { rows } = await ctx.get(SignIns, {});
	// An app has one sign-in; one more may be there for a moment while a new start takes its place.
	const found = await rows.ofIdentity.page({ provider: DESKTOP_APP, subject: app.app }, 10, ctx);
	return found.items.some(({ signIn }) => signIn === me.signIn);
}
