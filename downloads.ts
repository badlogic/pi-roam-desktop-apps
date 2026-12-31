// The two addresses a download comes from. The Windows file is the person's own request, signed in for one use. The
// Mac's is asked by curl, which is signed in as nobody: its address carries a key that fetches the app once and does
// nothing else, as a command is seen in process lists, histories and proxies. What signs in is made as the file or the
// script is sent, so nothing else ever holds it.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, PublicAddresses, Things } from "@earendil-works/pi-roam/v1/server";
import { hostOrigin } from "./address.ts";
import { windowsDownload } from "./app-file.ts";
import { exeName } from "./app-name.ts";
import { installer } from "./installer.ts";
import { macFile } from "./launchers.ts";
import { downloadScript, NO_ADDRESS_SCRIPT, USED_SCRIPT } from "./mac-files.ts";
import { type AppId, MAC_PATH, WINDOWS_PATH } from "./own.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { appKey, checkMakes, hasSignInFrom, newLink } from "./sign-in.ts";
import { AppsStore, type StoredApp } from "./store.ts";
import { mayRead, targetOf } from "./targets.ts";

/** Serves the downloads' routes on `host`. */
export function serveDownloads(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, desktopAppsPlugin.id("downloads"), (self) => {
		const router = self.registry(Http);
		const addresses = self.registry(PublicAddresses);
		// Asked now, not when the app was handed out: the Pi may answer elsewhere since.
		const originOf = (request: HttpRequest) =>
			hostOrigin({
				admitted: request.origin,
				hosts: router.value.hosts,
				hosted: addresses.value.find((address) => address.kind === "host")?.origin,
			});
		self.contribute(Http, {
			routes: {
				[`GET ${WINDOWS_PATH}/:app`]: (request, ctx) => windowsFile(request, originOf(request), ctx),
				[`GET ${MAC_PATH}/:key`]: {
					public: true,
					handler: (request, ctx) => macCommand(request, originOf(request), ctx),
				},
			},
		});
	});
}

const NO_STORE = { "Cache-Control": "no-store" } as const;
const NOT_FOUND: HttpResponse = { kind: "error", status: 404 };

/** Only a fetch gets a secret: a look at the headers would use it up. */
const ONLY_GET: HttpResponse = { kind: "error", status: 405 };

async function windowsFile(request: HttpRequest, origin: string | undefined, ctx: Ctx): Promise<HttpResponse> {
	if (request.method !== "GET") return ONLY_GET;
	// The file holds a new sign-in, so no app fetches one.
	await checkMakes(ctx);
	const me = ctx.principal as PiRoamPrincipal | undefined;
	const store = await ctx.get(AppsStore, {});
	const app = await store.one({ app: request.params.app as AppId }, ctx);
	const isTheirs = me?.kind === "person" && app?.person === me.person;
	if (app === null || !isTheirs || app.system !== "windows" || !(await isFetchable(app, ctx))) return NOT_FOUND;
	if (origin === undefined) return { kind: "error", status: 409, message: "This Pi has no address of its own." };
	const { secret, link } = newLink("download");
	const files = await installer(app, origin, await iconOf(app, ctx), secret);
	const file = windowsDownload(files.get("pi-app.exe")!, files.get("app.json")!, files.get("icon.ico")!);
	if (!(await store.fetched({ app: app.app, link, origin }, ctx))) return NOT_FOUND;
	return {
		kind: "bytes",
		mime: "application/vnd.microsoft.portable-executable",
		size: file.length,
		read: async (offset, length) => file.subarray(offset, offset + length),
		download: exeName(app.name),
		headers: NO_STORE,
	};
}

async function macCommand(request: HttpRequest, origin: string | undefined, ctx: Ctx): Promise<HttpResponse> {
	if (request.method !== "GET") return ONLY_GET;
	const key = appKey(request.params.key);
	const store = await ctx.get(AppsStore, {});
	const app = key === undefined ? null : await store.keyed(key, ctx);
	if (key === undefined || app === null || app.system !== "macos" || !(await isFetchable(app, ctx))) {
		return script(USED_SCRIPT);
	}
	if (origin === undefined) return script(NO_ADDRESS_SCRIPT);
	const { secret, link } = newLink("download");
	const template = Buffer.from(await macFile("download.sh.template")).toString();
	const made = downloadScript(template, await installer(app, origin, await iconOf(app, ctx), secret));
	return script((await store.fetched({ ...key, link, origin }, ctx)) ? made : USED_SCRIPT);
}

/** `text` for the shell that asked for it. */
function script(text: string): HttpResponse {
	const bytes = Buffer.from(text);
	return {
		kind: "bytes",
		mime: "text/x-shellscript; charset=utf-8",
		size: bytes.length,
		read: async (offset, length) => bytes.subarray(offset, offset + length),
		headers: NO_STORE,
	};
}

/**
 * Whether `app` can still be fetched: its person may read what it shows, and has a sign-in from before it was handed out
 * (`sign-in.ts`).
 */
export async function isFetchable(app: StoredApp, ctx: Ctx): Promise<boolean> {
	if (app.gone || app.bare || !(await hasSignInFrom(app.person, app.handedAt, ctx))) return false;
	return mayRead(await ctx.get(Things, {}), app.person, targetOf(app), ctx);
}

async function iconOf({ app }: StoredApp, ctx: Ctx) {
	const pictures = await (await ctx.get(AppsStore, {})).icon({ app }, ctx);
	return new Map(pictures.map(({ size, png }) => [size, png] as const));
}
