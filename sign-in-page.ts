// The page an app opens first (`sign-in.ts`): it takes the secret out of the address, posts it, keeps the sign-in the
// answer brings as Pi's own page does and leaves for the app, so Back never comes here again. It runs before any
// sign-in, without a plugin's page code: plain script with the response's nonce, and a stylesheet of its own.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SIGNED_OUT_TEXTS } from "./messages.ts";

/** The page's script; `path` is where it posts to. */
function script(path: string): string {
	return `const texts = ${JSON.stringify(SIGNED_OUT_TEXTS)};
const language = navigator.language.startsWith("de") ? "de" : "en";
const t = texts[language];
document.documentElement.lang = language;
const token = location.hash.slice(1);
history.replaceState(null, "", ${JSON.stringify(path)});
const by = (id) => document.getElementById(id);
const say = (title, text, again) => {
	by("title").textContent = title;
	by("text").textContent = text;
	by("again").hidden = !again;
};
by("again").textContent = t.tryAgain;
const start = async () => {
	say(t.signingIn, "", false);
	const headers = { "content-type": "application/json" };
	const kept = localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)});
	if (kept) headers.authorization = "Bearer " + kept;
	let answer;
	try {
		const response = await fetch(${JSON.stringify(path)}, { method: "POST", headers, body: JSON.stringify({ token }) });
		if (!response.ok && response.status !== 403 && response.status !== 409) throw new Error();
		answer = await response.json();
	} catch {
		say(t.failed, "", true);
		return;
	}
	if (answer.token) localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, answer.token);
	if (answer.open) location.replace(answer.open);
	else if (answer.other) say(t.other, t.otherText, false);
	else say(t.used, t.usedText, false);
};
by("again").addEventListener("click", start);
// The same address once more, on this page: the browser changes the fragment alone.
addEventListener("hashchange", () => location.reload());
start();`;
}

/** The page at `path`. */
export function signInPage(path: string, nonce: string): string {
	return page(path, nonce, script(path));
}

/**
 * The page a launcher opens as it removes its app: it has the server end the app it is signed in as, and says how that
 * went in its fragment, which is all the launcher reads.
 */
export function removedPage(path: string, nonce: string): string {
	return page(
		path,
		nonce,
		`const texts = ${JSON.stringify(SIGNED_OUT_TEXTS)};
const language = navigator.language.startsWith("de") ? "de" : "en";
document.documentElement.lang = language;
const ended = (isDone) => {
	document.getElementById("title").textContent = texts[language][isDone ? "removed" : "notRemoved"];
	location.hash = isDone ? "done" : "failed";
};
const kept = localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)});
if (kept) {
	fetch(${JSON.stringify(`${path}removed`)}, { method: "POST", headers: { authorization: "Bearer " + kept } }).then(
		({ ok }) => {
			if (ok) localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)});
			ended(ok);
		},
		() => ended(false),
	);
} else ended(false);`,
	);
}

function page(path: string, nonce: string, script: string): string {
	return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pi</title>
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="${path}page.css">
<main>
<h1 id="title" role="status"></h1>
<p id="text"></p>
<button id="again" type="button" hidden></button>
</main>
<script nonce="${nonce}">
${script}
</script>
</html>
`;
}

/** The page's look, in the tokens of Pi's own pages. */
export const SIGN_IN_STYLES = Buffer.from(`:root {
	color-scheme: light dark;
	--semantic-font-family-ui: var(--primitive-font-family-sans-serif);
}
body {
	margin: 0;
	min-block-size: 100dvh;
	display: grid;
	place-items: center;
	background: var(--semantic-color-background-canvas);
	color: var(--semantic-color-text-primary);
	font: var(--semantic-typography-ui-primary);
}
main {
	box-sizing: border-box;
	inline-size: min(100%, 28rem);
	padding: var(--semantic-dimension-space-gap-large);
	text-align: center;
}
h1 { margin: 0; font: var(--semantic-typography-ui-label); }
p { margin: var(--semantic-dimension-space-gap-small) 0 0; color: var(--semantic-color-text-secondary); }
[hidden] { display: none; }
button {
	margin-block-start: var(--semantic-dimension-space-gap-medium);
	min-block-size: var(--semantic-dimension-size-x-large);
	padding-inline: var(--semantic-dimension-space-gap-medium);
	border: 0;
	border-radius: var(--semantic-dimension-radius-small);
	background: var(--semantic-color-background-fill-primary);
	color: var(--semantic-color-text-on-primary-fill);
	font: var(--semantic-typography-ui-primary);
	cursor: pointer;
}
`);
