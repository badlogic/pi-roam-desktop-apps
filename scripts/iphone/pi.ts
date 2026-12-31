// A Pi of its own with the plugin, for a simulator on this Mac: https://localhost:<port>, over a certificate of a test
// authority. It makes what the steps open and answers a few plain requests on <port + 1>:
//
//     GET /link?name=<name>&thing=<file|plan>   a new app's link       GET /device   a link that signs Safari in
//     GET /remove?name=<name>                   Remove in the list     GET /apps     the person's list
//     GET /away?seconds=<n>                     off for a while        GET /place    the document's address in Pi
//     GET /silent?seconds=<n>[&but=<path part>] takes requests, answers none (but these)   GET /asked  what it was asked then
//
// Run from the repository: node --import @earendil-works/pi-roam/v1/testing/register scripts/iphone/pi.ts <port> <key> <cert>

import { readFileSync } from "node:fs";
import { request as ask, createServer } from "node:http";
import { createServer as createTls } from "node:https";
import { connect } from "node:net";
import type { Duplex } from "node:stream";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { BY, ICON, mineSignedIn, pluginCopy, signedIn, world } from "../../test/world.ts";

const [port = "8543", key = "", cert = ""] = process.argv.slice(2);
const host = `localhost:${port}`;
const w = await world(await pluginCopy(), { hosts: [host] });
const me = await signedIn(w, w.me);

/** Shows what an app on a phone has to do: a file, the microphone, the keyboard, links, where its edges are. */
const WIDGET = `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;font:17px -apple-system;background:#dff}div{padding:12px}#bottom{position:fixed;inset:auto 0 0;background:#fc8}</style>
<div>Widget top</div><div><input type="file" id="file" aria-label="Pick a file"> <button id="mic">Microphone</button></div><div><input id="text" placeholder="Type here"></div><div><a href="https://example.com/" target="_blank">Elsewhere</a></div><p id="says" style="padding:12px">nothing yet</p><div id="bottom">Widget bottom</div>
<script>file.onchange = async () => { const it = file.files[0]; says.textContent = "file " + it.size + " bytes"; };
mic.onclick = () => navigator.mediaDevices?.getUserMedia({ audio: true }).then(() => { says.textContent = "microphone on"; }, (e) => { says.textContent = "microphone: " + e.name; }) ?? (says.textContent = "no microphone here");
text.oninput = () => { says.textContent = "typed " + text.value; };</script>`;
const things: Record<string, string> = {
	plan: await w.server.host.root(async (ctx) => {
		const markdown = "# Plan\n\n[A page elsewhere](https://example.com/)\n\nMore text.";
		const args = { workspace: w.home, name: "Plan", input: { markdown }, by: BY };
		return (await makeThing(await ctx.get(Things, {}), DocumentKind, args, ctx)).thing;
	}, context),
	file: await w.server.host.root(async (ctx) => {
		const args = { workspace: w.home, name: "Cutter", input: { html: WIDGET }, by: BY };
		return (await makeThing(await ctx.get(Things, {}), WidgetKind, args, ctx)).thing;
	}, context),
};

/** The person's list, as their page has it. */
const list = () => mineSignedIn(w, me, async (apps, ctx) => (await until(apps.apps, () => true, ctx)).rows);

const options = { key: readFileSync(key), cert: readFileSync(cert) };
/** While the Pi is silent: until when it answers nothing, and what it was asked meanwhile, with the milliseconds since. */
let silent: { readonly over: Promise<void>; readonly since: number; readonly but: string | null } | undefined;
const asked: string[] = [];
const held = async (method: string | undefined, url: string | undefined) => {
	if (silent === undefined) return;
	asked.push(`${Date.now() - silent.since} ${method} ${url}`);
	if (silent.but === null || !url?.includes(silent.but)) await silent.over;
};

const front = createTls(options, async (from, to) => {
	await held(from.method, from.url);
	const { method, url, headers } = from;
	const on = ask({ host: "127.0.0.1", port: w.server.port, method, path: url, headers }, (answer) => {
		to.writeHead(answer.statusCode!, answer.headers);
		answer.pipe(to);
	});
	on.on("error", () => to.writeHead(502).end());
	from.pipe(on);
});
const upgraded = new Set<Duplex>();
front.on("upgrade", async (from, socket, head) => {
	upgraded.add(socket);
	socket.on("close", () => upgraded.delete(socket));
	socket.on("error", () => socket.destroy());
	await held("UPGRADE", from.url);
	const on = connect(w.server.port, "127.0.0.1", () => {
		const { rawHeaders } = from;
		const lines = rawHeaders.map((each, at) => (at % 2 === 0 ? `${each}: ` : `${each}\r\n`)).join("");
		on.write(`${from.method} ${from.url} HTTP/1.1\r\n${lines}\r\n`);
		on.write(head);
		on.pipe(socket).pipe(on);
	});
	on.on("error", () => socket.destroy());
	socket.on("error", () => on.destroy());
});
front.listen(Number(port));

createServer(async (from, to) => {
	const { pathname, searchParams } = new URL(from.url!, "http://x");
	const name = searchParams.get("name") ?? "App";
	const answer = async (): Promise<string> => {
		switch (pathname) {
			case "/link": {
				const thing = things[searchParams.get("thing") ?? "plan"] as never;
				const args = { workspace: w.home, thing, name, icon: ICON, system: "phone" as const };
				const handed = await mineSignedIn(w, me, (apps, ctx) => apps.download(args, ctx));
				return handed.kind === "phone" ? handed.url : "";
			}
			case "/device":
				return w.server.host.root(
					async (ctx) => (await (await ctx.get(MySignIns, {})).linkDevice({ origin: `https://${host}` }, ctx)).url,
					context,
					{ principal: me },
				);
			case "/remove": {
				const row = (await list()).find((each) => each.name === name);
				return JSON.stringify(
					row && (await mineSignedIn(w, me, (apps, ctx) => apps.remove({ app: row.app }, ctx))),
				);
			}
			case "/delete":
				await w.server.host.root(
					async (ctx) => (await ctx.get(Things, {})).remove({ thing: things.plan as never }, ctx),
					context,
					{ principal: me },
				);
				return "deleted";
			case "/away": {
				// As a Pi that is off: nothing listens, and what was open ends.
				front.close();
				front.closeAllConnections();
				for (const socket of upgraded) socket.destroy();
				setTimeout(() => front.listen(Number(port)), Number(searchParams.get("seconds")) * 1000);
				return "away";
			}
			case "/silent": {
				// As one behind a network that lets nothing back: it takes every request and answers none.
				for (const socket of upgraded) socket.destroy();
				asked.length = 0;
				const over = new Promise<void>((end) => setTimeout(end, Number(searchParams.get("seconds")) * 1000));
				silent = { over, since: Date.now(), but: searchParams.get("but") };
				void over.then(() => {
					silent = undefined;
				});
				return "silent";
			}
			case "/asked":
				return asked.join("\n");
			case "/place":
				return `https://${host}/at/w/${w.home}/t/${things.plan}`;
			default:
				return JSON.stringify(
					(await list()).map(({ name, system, opened, state }) => ({ name, system, opened, state })),
				);
		}
	};
	to.end(`${await answer().catch(String)}\n`);
}).listen(Number(port) + 1, "127.0.0.1");
console.log("up");
