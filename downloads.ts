// The two addresses a download comes from. The Windows file is the person's own request, signed in for one use; its
// secret is made as it is sent, so nothing else ever holds it. The Mac's is asked by curl, which is signed in as nobody:
// its address carries the app's secret, good until the app first started, the link ran out or the app was removed.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/pi-roam/v1/server";
import { windowsDownload } from "./app-file.ts";
import { exeName } from "./app-name.ts";
import { installer } from "./installer.ts";
import { macFile } from "./launchers.ts";
import { downloadScript, USED_SCRIPT } from "./mac-files.ts";
import { type AppId, MAC_PATH, WINDOWS_PATH } from "./own.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { appKey, newLink } from "./sign-in.ts";
import { AppsStore, type StoredApp } from "./store.ts";
import { mayRead, targetOf } from "./targets.ts";

/** Serves the downloads' routes on `host`. */
export function serveDownloads(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, desktopAppsPlugin.id("downloads"), (self) => {
		self.contribute(Http, {
			routes: {
				[`GET ${WINDOWS_PATH}/:app`]: windowsFile,
				[`GET ${MAC_PATH}/:key`]: { public: true, handler: macCommand },
			},
		});
	});
}

const NO_STORE = { "Cache-Control": "no-store" } as const;

async function windowsFile(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const me = ctx.principal as PiRoamPrincipal | undefined;
	// Only a fetch makes the secret: a look at the headers would use it up.
	if (request.method !== "GET") return { kind: "error", status: 405 };
	const store = await ctx.get(AppsStore, {});
	const app = await store.one({ app: request.params.app as AppId }, ctx);
	const isTheirs = me?.kind === "person" && app?.person === me.person;
	if (app === null || !isTheirs || app.system !== "windows" || app.gone || !(await isReadable(app, ctx))) {
		return { kind: "error", status: 404 };
	}
	const { secret, link } = newLink("download");
	if (!(await store.link({ app: app.app, link }, ctx))) return { kind: "error", status: 404 };
	const files = await installer(app, await iconOf(app, ctx), secret);
	const file = windowsDownload(files.get("pi-app.exe")!, files.get("app.json")!, files.get("icon.ico")!);
	await store.note({ app: app.app, fetched: true }, ctx);
	return {
		kind: "bytes",
		mime: "application/vnd.microsoft.portable-executable",
		size: file.length,
		read: async (offset, length) => file.subarray(offset, offset + length),
		download: exeName(app.name),
		headers: NO_STORE,
	};
}

async function macCommand(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const key = appKey(request.params.key);
	const store = await ctx.get(AppsStore, {});
	const app = key === undefined ? null : await store.check(key, ctx);
	if (key === undefined || app === null || app.system !== "macos" || !(await isReadable(app, ctx))) {
		return script(USED_SCRIPT);
	}
	if (request.method !== "GET") return { kind: "error", status: 405 };
	const template = Buffer.from(await macFile("download.sh.template")).toString();
	const made = downloadScript(template, await installer(app, await iconOf(app, ctx), key.secret));
	await store.note({ app: app.app, fetched: true }, ctx);
	return script(made);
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

/** Whether `app`'s person may read what it shows now. */
async function isReadable(app: StoredApp, ctx: Ctx): Promise<boolean> {
	return mayRead(await ctx.get(Things, {}), app.person, targetOf(app), ctx);
}

async function iconOf({ app }: StoredApp, ctx: Ctx) {
	const pictures = await (await ctx.get(AppsStore, {})).icon({ app }, ctx);
	return new Map(pictures.map(({ size, png }) => [size, png] as const));
}
