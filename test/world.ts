// What the tests share: a copy of the plugin with stand-in launchers, a Pi with a host name or none, people, things to
// install, and computers that are folders.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { createHost, webSocketLink } from "@earendil-works/chord";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type MessageData,
	type PiRoamPrincipal,
	type Reference,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ids, owner, type PagePerson, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
// @ts-expect-error: it comes without types, and nothing of it is used but its headers.
import { WebSocket } from "ws";
import { ICON_SIZES } from "../icon-sizes.ts";
import { type AppId, type AppRow, type Handed, type HandedApp, MyDesktopApps } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The computers' plugin. */
export const COMPUTERS = join(ROOT, "test/computers-plugin");

/** The Pi's host name in the tests that give it one. */
export const HOST = "pi.example.test";

/**
 * The plugin's own files in a folder of their own, with stand-in launchers (`real`: those of the repository; `root`: another
 * version's folder): the
 * repository can't be a test server's plugin, as Pi Roam's built-in plugins under its `node_modules` would lie inside.
 */
export async function pluginCopy(real = false, root = ROOT): Promise<string> {
	const copy = await mkdtemp(join(tmpdir(), "desktop-apps-plugin-"));
	for (const name of await readdir(root))
		if (/\.(ts|tsx|css|json|md)$/.test(name) && name !== "package-lock.json")
			await cp(join(root, name), join(copy, name));
	if (real) {
		await cp(join(ROOT, "launcher"), join(copy, "launcher"), { recursive: true });
		return copy;
	}
	const [bin, macos] = [join(copy, "launcher/bin"), join(copy, "launcher/macos")];
	await mkdir(bin, { recursive: true });
	await mkdir(macos, { recursive: true });
	const sums: string[] = [];
	for (const name of ["pi-app.exe", "pi-app-macos"]) {
		const bytes = await readFile(join(ROOT, "test/stand-ins", name));
		await writeFile(join(bin, name), bytes);
		sums.push(`${createHash("sha256").update(bytes).digest("hex")}  ${name}\n`);
	}
	await writeFile(join(bin, "SHA256SUMS"), sums.join(""));
	for (const name of ["install.sh", "uninstall.sh", "Info.plist.template", "download.sh.template"])
		await cp(join(ROOT, "test/stand-ins", name), join(macos, name));
	return copy;
}

/** A plugin giving the Pi the host names `hosts`, the first its public address, and with `relay` a relay's as well. */
export async function hostsPlugin(hosts: readonly string[], relay = false, at?: string): Promise<string> {
	const folder = at ?? (await mkdtemp(join(tmpdir(), "desktop-apps-hosts-")));
	const manifest = { name: "test.hosts", version: "0.0.1", title: "Hosts", description: "Host names for tests." };
	await writeFile(join(folder, "plugin.json"), JSON.stringify(manifest));
	await writeFile(
		join(folder, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
const named = plugin("test.hosts");
export default defineFacet((host) => {
	contribute(host, named.id("hosts"), (self) => {
		self.contribute(Http, { hosts: ${JSON.stringify(hosts)} });
		${hosts.length === 0 ? "" : `self.contribute(PublicAddresses, { kind: "host", origin: "https://${hosts[0]}" });`}
	});
	contribute(host, named.id("relay"), (self) => {
		${relay ? `self.contribute(PublicAddresses, { kind: "relay", base: "https://relay.example.net/pi", joinUrl: "https://relay.example.net/j" });` : ""}
	});
});
`,
	);
	return folder;
}

/** A PNG of one colour, `size` pixels wide and high. */
export function png(size: number, colour: readonly [number, number, number, number] = [200, 80, 40, 255]): Buffer {
	const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: size }, () => Buffer.from(colour))]);
	return pngOf(
		size,
		Array.from({ length: size }, () => row),
	);
}

/** A PNG of nothing but noise: at 512 pixels nearly as large as an icon may be. The same each time. */
export function noise(size: number): Buffer {
	let at = 11;
	const any = () => {
		at = (at * 16807) % 2147483647;
		return at % 256;
	};
	return pngOf(
		size,
		Array.from({ length: size }, () =>
			Buffer.from([0, ...Array.from({ length: size * 4 }, (_, at) => (at % 4 === 3 ? 255 : any()))]),
		),
	);
}

/** A PNG with detail everywhere, as a photo has it: hardly any smaller than its pixels. */
export function photo(size: number): Buffer {
	let at = 7;
	const grain = () => {
		at = (at * 16807) % 2147483647;
		return at % 12;
	};
	return pngOf(
		size,
		Array.from({ length: size }, (_, y) =>
			Buffer.from([
				0,
				...Array.from({ length: size }, (_, x) => [
					90 + grain() + x / 8,
					80 + grain() + y / 8,
					70 + grain(),
					255,
				]).flat(),
			]),
		),
	);
}

function pngOf(size: number, rows: readonly Buffer[]): Buffer {
	const head = Buffer.alloc(13);
	head.writeUInt32BE(size, 0);
	head.writeUInt32BE(size, 4);
	head.set([8, 6, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(Buffer.concat(rows))),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** A PNG's part. */
export function chunk(type: string, body: Uint8Array): Buffer {
	const named = Buffer.concat([Buffer.from(type, "latin1"), body]);
	const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
	length.writeUInt32BE(body.length);
	sum.writeUInt32BE(crc32(named));
	return Buffer.concat([length, named, sum]);
}

/** An icon as the page sends it. */
export const ICON = ICON_SIZES.map((size) => png(size));

/** A Pi with the plugin on it. */
export type World = {
	readonly server: TestServer;
	readonly me: PagePerson;
	readonly pi: WorkspaceId;
	/** A project below it, where the things and computers are. */
	readonly home: WorkspaceId;
	close(): Promise<void>;
};

/** A World whose Pi can start again under other host names. */
export type NamedWorld = World & { renamed(hosts: readonly string[]): Promise<NamedWorld> };

/** A test server with the plugin at `plugin`, answering at `HOST` too unless `hosts` says otherwise. */
export async function world(
	plugin: string,
	{ hosts = [HOST], relay = false }: { readonly hosts?: readonly string[]; readonly relay?: boolean } = {},
): Promise<NamedWorld> {
	const named = await hostsPlugin(hosts, relay);
	const server = await testServer({ plugins: [plugin, COMPUTERS, named] }, context);
	const { pi, home } = await makeHome(server);
	const me = await owner(server, context);
	await signedIn({ server }, me);
	const at = (server: TestServer): NamedWorld => ({
		...{ server, pi, home, me },
		close: async () => {
			await server.close(context);
			await rm(named, { recursive: true, force: true });
		},
		renamed: async (hosts) => {
			await hostsPlugin(hosts, false, named);
			return at(await server.restart(context));
		},
	});
	return at(server);
}

export const BY = { kind: "plugin", plugin: ids.plugin("badlogic.desktop-apps") } as const;

/** A project below the Pi of `server`. */
export function makeHome(server: TestServer): Promise<{ pi: WorkspaceId; home: WorkspaceId }> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const input = { folder: ids.folder(server.home) };
		const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Home", input, by: BY }, ctx);
		return { pi, home: workspace };
	}, context);
}

/** A document named `name` in `workspace`. */
export function makeDocument({ server }: Pick<World, "server">, workspace: WorkspaceId, name: string) {
	return server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ workspace, name, input: { markdown: name }, by: BY },
					ctx,
				)
			).thing,
		context,
	);
}

/** A computer named `name` in `workspace` that plays `plays`, and its folder. */
export async function makeComputer(
	{ server }: Pick<World, "server">,
	workspace: WorkspaceId,
	name: string,
	plays: "windows" | "macos-15" | "macos-12" | "linux",
): Promise<{ readonly machine: MachineId; readonly folder: string }> {
	const folder = await mkdtemp(join(tmpdir(), "desktop-apps-computer-"));
	const machine = await server.host.root(async (ctx) => {
		const args = {
			kind: "test.computers.computer" as KindName,
			workspace,
			name,
			input: { plays, home: folder },
			by: BY,
		};
		// Made of a kind that is a machine.
		return (await (await ctx.get(Things, {})).make(args, ctx)).thing as unknown as MachineId;
	}, context);
	return { machine, folder };
}

/** This device of `server`. */
export function thisDevice(server: TestServer): Promise<MachineId> {
	return server.host.root(async (ctx) => {
		const device = await ctx.get(OneThing, { kind: ThisDevice.name });
		return ids.thing(await until(device.thing, (id) => id !== "", within("This device", ctx)), ThisDevice);
	}, context);
}

/**
 * Runs `work` over a connection of `who`'s own, as a page's: with a sign-in the Pi knows, which ends with it. (A test
 * server's own connections name one that doesn't exist, as if it had ended.)
 */
export async function as<T>(
	{ server }: Pick<World, "server">,
	who: PiRoamPrincipal,
	work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	host?: string,
): Promise<T> {
	if (who.kind !== "person") {
		const link = await server.client(who, context, host === undefined ? {} : { host });
		return link.root(work, context);
	}
	const { person, name } = who;
	const signIns = <R>(call: (signIns: Reference<typeof SignIns>, ctx: Ctx) => Promise<R>) =>
		server.host.root(async (ctx) => call(await ctx.get(SignIns, {}), ctx), context);
	const { token, signIn } = await signIns((all, ctx) =>
		all.issue({ person, name, provider: "test", subject: person, label: "a page", kind: "browser" }, ctx),
	);
	const headers = { authorization: `Bearer ${token}`, ...(host === undefined ? {} : { host }) };
	const client = createHost<PiRoamPrincipal>({ onError: () => {} });
	try {
		const socket = new WebSocket(`ws://127.0.0.1:${server.port}/chord`, { headers });
		client.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
		await client.load([], context);
		return await client.root(work, context);
	} finally {
		await client.close(context);
		await signIns((all, ctx) => all.revoke({ person, signIn }, ctx));
	}
}

/** `who`'s apps, over a page's connection to `host` (the Pi's host name unless said). */
export function mine<T>(
	at: Pick<World, "server">,
	who: PiRoamPrincipal,
	work: (apps: Mine, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	host: string | undefined = HOST,
): Promise<T> {
	return as(at, who, async (ctx) => work(await ctx.get(MyDesktopApps, {}), ctx), host);
}
type Mine = Reference<typeof MyDesktopApps>;

/** What `call` hands over; where it asks about others first, with a yes to just these. */
export async function sure(call: (knowing?: string) => Promise<Handed>): Promise<HandedApp> {
	let handed = await call();
	if (handed.kind === "asks") handed = await call(handed.users.key);
	assert.notEqual(handed.kind, "asks");
	return handed as HandedApp;
}

/** `mine` for a person with a sign-in of their own (`signedIn`), which a test server's connection would replace. */
export function mineSignedIn<T>(
	{ server }: Pick<World, "server">,
	who: PiRoamPrincipal,
	work: (apps: Mine, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return server.host.root(async (ctx) => work(await ctx.get(MyDesktopApps, {}), ctx), context, { principal: who });
}

/** `who`'s list once `done` holds for it. */
export function listed(
	at: Pick<World, "server">,
	who: PiRoamPrincipal,
	done: (rows: readonly AppRow[]) => boolean = () => true,
) {
	return mine(at, who, async (apps, ctx) => {
		return (await until(apps.apps, ({ rows }) => done(rows), within("the list", ctx))).rows;
	});
}

/** A request to the Pi as another computer sends one to its host name; `token` signs it in. */
export function request(
	{ server }: Pick<World, "server">,
	path: string,
	{ token, body, host = HOST, method }: { token?: string; body?: unknown; host?: string; method?: string } = {},
): Promise<Response> {
	const headers: Record<string, string> = { "x-test-host": host };
	if (token !== undefined) headers.authorization = `Bearer ${token}`;
	if (body !== undefined) headers["content-type"] = "application/json";
	return fetchAt(server.port, path, { method: method ?? (body === undefined ? "GET" : "POST"), headers, host, body });
}

/** `fetch` lets nobody name another host, so this one speaks HTTP itself. */
async function fetchAt(
	port: number,
	path: string,
	{ method, headers, host, body }: { method: string; headers: Record<string, string>; host: string; body: unknown },
): Promise<Response> {
	const { request: send } = await import("node:http");
	return new Promise((resolve, reject) => {
		const sent = send({ host: "127.0.0.1", port, path, method, headers: { ...headers, host } }, (answer) => {
			const chunks: Buffer[] = [];
			answer.on("data", (chunk: Buffer) => chunks.push(chunk));
			answer.on("error", reject);
			answer.on("end", () => {
				const headers = new Headers(Object.entries(answer.headers).map(([name, value]) => [name, String(value)]));
				resolve(new Response(Buffer.concat(chunks), { status: answer.statusCode!, headers }));
			});
		});
		sent.on("error", reject);
		sent.end(body === undefined ? undefined : JSON.stringify(body));
	});
}

/** The secret and app of a start address. */
export function startOf(start: string): { readonly token: string; readonly app: AppId } {
	const token = new URL(start).hash.slice(1);
	return { token, app: token.split(".")[0] as AppId };
}

/** The start's token in the script a Mac command fetched; none in one that only says something. */
export function startIn(script: string): string | undefined {
	const start = /'([\w+/=]+)' \| base64 -d > "\$folder\/start"/.exec(script)?.[1];
	return start === undefined ? undefined : startOf(Buffer.from(start, "base64").toString()).token;
}

/** Starts an app as its window does: posts the token of `start`. */
export async function redeem(at: Pick<World, "server">, token: unknown, signIn?: string) {
	const response = await request(at, "/_pi-roam/sign-in/desktop-app/", {
		body: { token },
		...(signIn === undefined ? {} : { token: signIn }),
	});
	const isJson = response.headers.get("content-type")?.startsWith("application/json") === true;
	const answer = isJson
		? ((await response.json()) as { readonly open?: string; readonly token?: string; readonly other?: true })
		: {};
	return { status: response.status, ...answer };
}

/** Whom sign-in token `token` signs in, if anyone. */
export function whoIs({ server }: Pick<World, "server">, token: string): Promise<PiRoamPrincipal | null> {
	return server.host.root(async (ctx) => (await ctx.get(SignIns, {})).verify(token, ctx), context);
}

/** A person with a sign-in, as a page has: a download asks for one, and a link is good only while there is one. */
export async function signedIn(
	{ server }: Pick<World, "server">,
	{ person, name }: PagePerson,
): Promise<PiRoamPrincipal> {
	const { signIn } = await server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "a browser", kind: "browser" },
				ctx,
			),
		context,
	);
	return { kind: "person", person, name, signIn };
}

/** The token of a browser that `who` signs in now. */
export const browserOf = ({ server }: Pick<World, "server">, { person, name }: PagePerson): Promise<string> =>
	server.host.root(async (ctx) => {
		const args = { person, name, provider: "test", subject: "x", label: "", kind: "browser" } as const;
		return (await (await ctx.get(SignIns, {})).issue(args, ctx)).token;
	}, context);

/** Gives `who` `role` in `workspace`, or on `thing` there, as the owner. */
export function giveRole(
	at: World,
	who: PagePerson,
	role: "none" | "viewer" | "participant" | "editor" | "admin",
	workspace: WorkspaceId,
	thing?: string,
) {
	return as(at, at.me, async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace }), "share")!;
		const party = { kind: "person", person: who.person } as const;
		await share.setRole({ party, role, ...(thing === undefined ? {} : { thing }) } as never, ctx);
	});
}

/** Fails with `key`'s words. */
export async function refusedWith(work: Promise<unknown>, key: string): Promise<void> {
	await assert.rejects(work, (error: { details?: { message?: MessageData } }) => {
		assert.equal(error.details?.message?.key, key, String(error));
		return true;
	});
}
