// An app's one-time sign-in (the provider `desktop-app`): a link is one app's and signs in the person who installed it,
// once, on the browser that opens it, as a sign-in of its own whose subject is the app. It opens the app's address.
// - A link that was used or ran out does nothing, but for a browser that is signed in as that very app already: it goes
//   on (the first answer may have been lost on the way).
// - In a browser signed in as anyone or anything else it does nothing either and stays good: it would take that sign-in's
//   place without a word.
// - It is good only while its person has a sign-in from before it was made. So End sign-ins, which ends them all, ends
//   every app that never started too, and signing out of one browser doesn't.
//
// An app's sign-in makes no other: it installs, renews and downloads no app (`checkMakes`) and links no device
// (`linksDevices`). Whoever got hold of one would have a second that outlives its end.
//
// The way out is here too (`removed`): a launcher that removes an app opens that page in the app's own browser data, and
// the app the page is signed in as ends. The sign-in alone says which: no page can end another app.

import {
	type Ctx,
	type EpochMs,
	epochNow,
	epochPlus,
	forbidden,
	type PersonId,
	type PiRoamPrincipal,
	type SignInId,
} from "@earendil-works/pi-roam/v1";
import { type HttpResponse, hashToken, newToken, People, Things } from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_PREFIX, SignInFlow, type SignInProvider, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { APP_ID } from "./app-file.ts";
import { windowPath } from "./contract.ts";
import { messages } from "./messages.ts";
import { type AppId, isPhone } from "./own.ts";
import { removedPage, SIGN_IN_STYLES, signInPage } from "./sign-in-page.ts";
import { AppsStore, type StoredApp } from "./store.ts";
import { mayRead, targetOf } from "./targets.ts";

/** The provider's name, and so its routes' prefix. */
export const DESKTOP_APP = "desktop-app";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** How long a link lasts: on a connected computer it lies where the sign-in itself will, a download is easily passed on, a QR code is seen by whoever stands by. */
export const LINK_MS = { connected: 7 * DAY_MS, download: DAY_MS, phone: HOUR_MS } as const;

/** A new secret, a link's or a command's key's, and what the store keeps of it. */
export function newLink(lasts: keyof typeof LINK_MS) {
	const secret = newToken();
	const madeAt = epochNow();
	return { secret, link: { hash: hashToken(secret), madeAt, until: epochPlus(madeAt, LINK_MS[lasts]) } };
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

/** The provider and its routes. `linksDevices` is newer than Pi Roam 1.12.0, whose type and server know nothing of it. */
export const desktopAppProvider: SignInProvider & { readonly linksDevices: false } = {
	name: DESKTOP_APP,
	linksDevices: false,
	title: messages.message("provider"),
	routes: {
		"GET /": async ({ nonce }) => ({
			kind: "html",
			body: signInPage(`${SIGN_IN_PREFIX}${DESKTOP_APP}/`, nonce),
			headers: { "Cache-Control": "no-store" },
		}),
		"GET /removed": async ({ nonce }) => ({
			kind: "html",
			body: removedPage(`${SIGN_IN_PREFIX}${DESKTOP_APP}/`, nonce),
			headers: { "Cache-Control": "no-store" },
		}),
		"POST /removed": async (_request, ctx) => {
			const own = await signedInApp(ctx);
			if (own === undefined) return REFUSED;
			await (await ctx.get(AppsStore, {})).remove(own, ctx);
			await (await ctx.get(SignInFlow, {})).revokeIdentity({ provider: DESKTOP_APP, subject: own.app }, ctx);
			return { kind: "json", value: {}, headers: NO_STORE };
		},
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
			const own = await store.one({ app: key.app }, ctx);
			const isOwn = own !== null && (await isSignedInAs(own, ctx));
			// Before the link is touched: whoever is signed in here stays so, and the link is still good elsewhere.
			if (ctx.principal !== undefined && !isOwn) return OTHER;
			const app = await store.redeem(key, ctx);
			const token = app === null ? undefined : await signInApp(app, ctx);
			if (app !== null && token !== undefined) return opens(app, token);
			return isOwn ? opens(own) : REFUSED;
		},
	},
};

const NO_STORE = { "Cache-Control": "no-store" } as const;
const REFUSED: HttpResponse = { kind: "json", status: 403, value: {}, headers: NO_STORE };
/** The browser is signed in as someone or something else. */
const OTHER: HttpResponse = { kind: "json", status: 409, value: { other: true }, headers: NO_STORE };

function opens(app: StoredApp, token?: string): HttpResponse {
	const open = windowPath(targetOf(app));
	return {
		kind: "json",
		value: token === undefined ? { open } : { open, token },
		headers: NO_STORE,
	};
}

/** Signs in the person of `app` as the app; `undefined` when they, the app or its target went meanwhile. */
export async function signInApp(app: StoredApp, ctx: Ctx): Promise<string | undefined> {
	const { person } = app;
	const named = await (await ctx.get(People, {})).named({ person }, ctx);
	if (named === null || !(await mayRead(await ctx.get(Things, {}), person, targetOf(app), ctx))) return undefined;
	const flow = await ctx.get(SignInFlow, {});
	const signIns = await ctx.get(SignIns, {});
	const identity = { provider: DESKTOP_APP, subject: app.app } as const;
	await flow.identify({ ...identity, person }, ctx);
	const done = await flow.complete(
		{
			...identity,
			name: named.name,
			makes: "none",
			label: `${app.name} (${isPhone(app.system) ? "phone app" : "desktop app"})`,
			kind: "browser",
		},
		ctx,
	);
	if (done.kind !== "signed-in") return undefined;
	const { signIn, token } = done.issued;
	// Asked now that it is there: Remove and End sign-ins end the sign-ins they find, and this one may have come right after.
	const still = await (await ctx.get(AppsStore, {})).one({ app: app.app }, ctx);
	if (still === null || still.gone || !(await hasSignInFrom(person, app.linkMadeAt, ctx, signIn))) {
		await signIns.revoke({ person, signIn }, ctx);
		return undefined;
	}
	// An app has one sign-in: a new start ends the one before. Only now, as that one may be the one from before the link.
	const page = await signIns.rows.ofIdentity.page(identity, SIGN_INS_PAGE, ctx);
	for (const { signIn: before } of page.items)
		if (before !== signIn) await signIns.revoke({ person, signIn: before }, ctx);
	return token;
}

/** How many sign-ins a read takes; an app has one, two while a new start takes the place of the one before. */
const SIGN_INS_PAGE = 100;

/** Every sign-in of `person`, the last used first. */
async function* signInsOf(person: PersonId, ctx: Ctx) {
	const { rows } = await ctx.get(SignIns, {});
	let after: string | undefined;
	do {
		const page = await rows.ofPersonByLastUse.page(
			{ person },
			SIGN_INS_PAGE,
			ctx,
			after === undefined ? {} : { after },
		);
		yield* page.items;
		after = page.next;
	} while (after !== undefined);
}

/** Whether `person` has a sign-in, other than `made`, that was made by the time `at` and never ended. */
export async function hasSignInFrom(person: PersonId, at: EpochMs, ctx: Ctx, made?: SignInId): Promise<boolean> {
	// `made` is left out by name: a link can be made and opened within one millisecond.
	for await (const { createdAt, signIn } of signInsOf(person, ctx))
		if (createdAt <= at && signIn !== made) return true;
	return false;
}

/** The sign-in the call was made with: `null` for one that ended, `undefined` where the caller has none of their own. */
async function callersSignIn(ctx: Ctx) {
	// The server authenticated it (Chord types an HTTP route's principal as any app's).
	const me = ctx.principal as PiRoamPrincipal | undefined;
	if (me?.kind !== "person" || me.signIn === undefined) return undefined;
	for await (const { signIn, provider, subject } of signInsOf(me.person, ctx))
		if (signIn === me.signIn) return { person: me.person, provider, subject };
	return null;
}

/** The app the request is signed in as, and its person. */
export async function signedInApp(ctx: Ctx): Promise<{ readonly app: AppId; readonly person: PersonId } | undefined> {
	const own = await callersSignIn(ctx);
	return own?.provider === DESKTOP_APP ? { app: own.subject as AppId, person: own.person } : undefined;
}

/** Refuses a call that makes a sign-in when it comes from an app's own, or from one that ended. */
export async function checkMakes(ctx: Ctx): Promise<void> {
	const own = await callersSignIn(ctx);
	if (own === null) throw forbidden("desktop-apps: the sign-in ended", { message: messages.message("noSignIn") });
	if (own?.provider === DESKTOP_APP) {
		throw forbidden("desktop-apps: an app makes no sign-ins", { message: messages.message("fromApp") });
	}
}

/** Whether the request comes from a browser signed in as `app`, for its person. */
async function isSignedInAs({ app, person }: StoredApp, ctx: Ctx): Promise<boolean> {
	const own = await signedInApp(ctx);
	return own?.app === app && own.person === person;
}
