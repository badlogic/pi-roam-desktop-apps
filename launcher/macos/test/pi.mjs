// A small Pi: a start address that signs in once, the app's page behind the sign-in, and whatever the tests ask for.
// Its page runs what the tests send it (`page(code)`). Every request is written down.
import { createServer } from "node:http";

/** A widget's frame in Pi Roam (roam/plugins/html-widgets/frame.ts, FRAME_CSP), which these files stand in for. */
const FRAME_CSP =
	"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src https:; worker-src blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-modals; frame-ancestors 'self'";
const WIDGET = `<!doctype html><meta charset=utf-8><style>body{font:14px system-ui;margin:12px;background:#eef} input,button,video{display:block;margin:10px 0}</style>
	<b>A widget</b><div id=stage></div><script>
	const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
	addEventListener("message", async (event) => {
		if (!event.data?.run) return;
		let answer;
		try { answer = { value: await new AsyncFunction(event.data.run)() }; } catch (error) { answer = { error: String(error?.stack ?? error) }; }
		parent.postMessage({ ran: event.data.id, ...answer }, "*");
	});
	const download = (file, name) => parent.postMessage({ download: file, name }, "*");
	</script>`;
/** What Pi's page does for its widget: runs what the tests send, saves what it hands over, as roam's download.tsx. */
const HOST = `
	window.inFrame = (code) => new Promise((resolve, reject) => {
		const id = Math.random();
		const heard = ({ data }) => {
			if (data?.ran !== id) return;
			removeEventListener("message", heard);
			data.error ? reject(new Error(data.error)) : resolve(data.value);
		};
		addEventListener("message", heard);
		document.querySelector("#widget").contentWindow.postMessage({ run: code, id }, "*");
	});
	addEventListener("message", ({ data }) => {
		if (!data?.download) return;
		const link = document.createElement("a");
		link.href = URL.createObjectURL(data.download.slice(0, data.download.size, "application/octet-stream"));
		link.download = data.name;
		link.click();
	});`;

export async function startPi({ host = "127.0.0.1", port = 0 } = {}) {
	const pi = { requests: [], secrets: new Map(), signedIn: new Set(), replaces: true, status: 0, startPage: undefined, pages: {}, removed: [] };
	const waiting = [];
	const queue = [];
	const results = new Map();
	let next = 1;

	const script = `
		(async () => {
			const view = Math.random().toString(36).slice(2);
			for (;;) {
				let job;
				try { job = await (await fetch("/next?view=" + view)).json(); } catch { await new Promise((r) => setTimeout(r, 300)); continue; }
				if (!job.id) continue;
				(async () => {
					let answer;
					try { answer = { value: await (0, eval)("(async () => {" + job.code + "})()") }; } catch (error) { answer = { error: String(error) }; }
					await fetch("/result?id=" + job.id, { method: "POST", body: JSON.stringify(answer) });
				})();
			}
		})();`;
	const body = {
		app: () => `<!doctype html><meta charset=utf-8><title>The page's own title</title>
			<style>body{font:16px system-ui;margin:24px} a,button,input{display:block;margin:14px 0}</style>
			<h1>The app's page</h1><div id=stage></div>
			<script>${HOST}</script><script>${pi.replaces ? 'history.replaceState(null, "", "/view/somewhere-else#now");' : ""}${script}</script>`,
		start: () => `<!doctype html><title>Signing in</title><p>Signing in
			<script>(async () => {
				const answer = await fetch("/redeem", { method: "POST", body: location.hash.slice(1) });
				if (answer.ok) { const { open, token } = await answer.json(); localStorage.setItem("sign-in", token); location.replace(open); } else document.body.textContent = "This link does not work.";
			})()</script>`,
	};

	const server = createServer((request, response) => {
		const url = new URL(request.url, `http://${request.headers.host}`);
		const session = /session=(\w+)/.exec(request.headers.cookie ?? "")?.[1];
		const seen = { method: request.method, path: url.pathname, query: url.search, agent: request.headers["user-agent"] ?? "", cookie: request.headers.cookie ?? "" };
		if (!["/next", "/result"].includes(url.pathname)) pi.requests.push(seen);
		const send = (status, type, text, headers = {}) => {
			response.writeHead(status, { "content-type": type, "cache-control": "no-store", ...headers });
			response.end(text);
		};
		let data = "";
		request.on("data", (part) => (data += part));
		request.on("end", () => {
			if (url.pathname === "/next") {
				const take = { response, view: url.searchParams.get("view") };
				waiting.push(take);
				response.on("close", () => {
					const at = waiting.indexOf(take);
					if (at >= 0) waiting.splice(at, 1);
				});
				return pump();
			}
			if (url.pathname === "/result") {
				results.get(Number(url.searchParams.get("id")))?.(JSON.parse(data));
				return send(200, "text/plain", "");
			}
			if (pi.first === url.pathname) return pi.pages[url.pathname](send, response, request);
			if (pi.status) return send(pi.status, "text/html", `<h1>A proxy's own page: ${pi.status}</h1>`);
			if (url.pathname === "/_pi-roam/sign-in/desktop-app/") return send(200, "text/html", (pi.startPage ?? body.start)());
			if (url.pathname === "/redeem") {
				const to = pi.secrets.get(data);
				if (!to) return send(403, "text/plain", "no");
				pi.secrets.delete(data);
				const name = Math.random().toString(36).slice(2);
				pi.signedIn.add(name);
				return send(200, "application/json", JSON.stringify({ open: to, token: name }), { "set-cookie": `session=${name}; Path=/; HttpOnly; Max-Age=31536000` });
			}
			if (url.pathname === "/widget") return send(200, "text/html", WIDGET, { "content-security-policy": FRAME_CSP });
			// The page that ends an app's sign-in, and what it asks (docs/design.md, "Removing").
			if (url.pathname === "/_pi-roam/sign-in/desktop-app/removed") {
				if (request.method === "GET") {
					return send(200, "text/html", `<!doctype html><p>Removing<script>fetch(location.pathname, { method: "POST", headers: { authorization: "Bearer " + localStorage.getItem("sign-in") } }).then((answer) => (location.hash = answer.ok ? "done" : "failed"), () => (location.hash = "failed"))</script>`);
				}
				// Pi keeps a browser's sign-in in localStorage: that is what has to be there.
				const token = (request.headers.authorization ?? "").replace("Bearer ", "");
				const known = pi.signedIn.delete(token);
				if (known) pi.removed.push(token);
				return send(known ? 200 : 401, "text/plain", "");
			}
			if (pi.pages[url.pathname]) return pi.pages[url.pathname](send, response, request);
			// Where the page moves its address to has to be the app's page too: a reload goes there.
			if (["/at/app", "/view/somewhere-else"].includes(url.pathname)) {
				return pi.signedIn.has(session) || pi.open ? send(200, "text/html", body.app()) : send(401, "text/html", "<h1>Signed out</h1>");
			}
			return send(200, "text/html", `<!doctype html><title>${url.pathname}</title><p>${url.pathname}`);
		});
	});

	function pump() {
		while (queue.length && waiting.length) {
			const { response } = waiting.pop();
			response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
			response.end(JSON.stringify(queue.shift()));
		}
	}

	const listen = (port) =>
		new Promise((resolve, reject) => server.once("error", reject).listen(port, host, () => resolve(server.address().port)));
	pi.port = await listen(port);
	pi.origin = `http://${host.includes(":") ? `[${host}]` : host}:${pi.port}`;
	pi.url = `${pi.origin}/at/app?app=badlogic.desktop-apps.window`;
	/** A start address that signs in once. */
	pi.start = (secret, to = pi.url) => {
		pi.secrets.set(`app.${secret}`, to);
		return `${pi.origin}/_pi-roam/sign-in/desktop-app/#app.${secret}`;
	};
	/** Runs `code` in the app's page and gives what it returns. */
	pi.page = (code, ms = 10000) =>
		new Promise((resolve, reject) => {
			const id = next++;
			const job = { id, code };
			const timer = setTimeout(() => {
				const at = queue.indexOf(job);
				if (at >= 0) queue.splice(at, 1);
				reject(new Error(`the page did not answer: ${code.slice(0, 80)}`));
			}, ms);
			results.set(id, (answer) => {
				clearTimeout(timer);
				results.delete(id);
				if (answer.error) reject(new Error(answer.error));
				else resolve(answer.value);
			});
			queue.push(job);
			pump();
		});
	/** The same in the widget's frame. */
	pi.frame = (code, ms) => pi.page(`return await inFrame(${JSON.stringify(code)})`, ms);
	/** Puts the widget into the page. */
	pi.widget = async () => {
		await pi.page(`await new Promise((resolve) => { const f = document.createElement("iframe"); f.id = "widget"; f.setAttribute("sandbox", "allow-scripts allow-modals"); f.style = "width:95%;height:420px;border:1px solid"; f.onload = resolve; f.src = "/widget"; document.querySelector("#stage").replaceChildren(f); })`);
	};
	/** Whether the page is there: one that waits for work. */
	pi.isUp = () => waiting.length > 0;
	pi.count = (path, from = 0) => pi.requests.slice(from).filter((r) => r.path === path).length;
	pi.stop = async () => {
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	};
	pi.back = () => listen(pi.port);
	return pi;
}
