// A page as Pi's window shows a widget.
// As plugins/html-widgets/frame.ts of Pi Roam serves a widget (FRAME_CSP).
const policy = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src https:; worker-src blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-modals; frame-ancestors 'self'";
const widget = `<!doctype html><meta charset=utf-8><style>body{margin:0}#zone{width:300px;height:100px;background:#cde}</style>
<div id=zone><input id=file type=file multiple style="width:200px;height:40px"></div><p>outside the zone</p>
<script>
	const AsyncFunction = (async () => {}).constructor;
	let files = [];
	file.onchange = () => { files = [...file.files]; how = "opened"; };
	let how = "";
	zone.ondragover = (e) => e.preventDefault();
	zone.ondrop = (e) => { e.preventDefault(); files = [...e.dataTransfer.files]; how = "dropped"; };
	const save = (blob, name) => parent.postMessage({ save: blob, name }, "*");
	addEventListener("message", async ({ data }) => {
		let answer;
		try { answer = { ok: await eval("(async () => {" + data.code + "})()") }; } catch (e) { answer = { error: String(e) }; }
		parent.postMessage({ answer, id: data.id }, "*");
	});
	parent.postMessage({ ready: 1 }, "*");
</script>`;
const around = `<!doctype html><meta charset=utf-8><style>body{margin:0}iframe{border:0;width:600px;height:300px;display:block}</style>
<iframe id=frame src=/widget sandbox="allow-scripts allow-modals"></iframe><p id=page>the page around it</p><script>
	const waiting = new Map(); let ready = false, n = 0;
	addEventListener("message", ({ data }) => {
		if (data.ready) ready = true;
		if (data.answer) waiting.get(data.id)(data.answer);
		if (data.save) { const a = document.createElement("a"); a.href = URL.createObjectURL(data.save); a.download = data.name; a.click(); }
	});
	const inFrame = (code) => new Promise((done) => { waiting.set(++n, done); frame.contentWindow.postMessage({ code, id: n }, "*"); });
</script>`;

export const widgetRoutes = { "/at/x": around, "/widget": (_, res) => res.writeHead(200, { "content-type": "text/html", "content-security-policy": policy }).end(widget) };
