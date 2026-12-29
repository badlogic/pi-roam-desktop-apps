// Breaks the plugin's rules one by one, each in a copy of the plugin, and sees the test that proves the rule fail:
//
//     node scripts/mutations.mjs [<part of a rule's name>]
//
// A rule that "SURVIVED" is not proved by its test. Each `find` has to be in its file exactly once.

import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

/** The rules: [name, file, find, replace, test file]. */
const RULES = [
	[
		"a link is used once",
		"store.ts",
		'tx.update(apps, { app }, { hash: "", linkUntil: NO_TIME });\n\t\t\t\t\treturn epochNow()',
		"return epochNow()",
		"sign-in",
	],
	[
		"a link runs out",
		"store.ts",
		"return epochNow() < row.linkUntil ? shown(row) : null;\n\t\t\t\t}, ctx),\n\t\t\tremove",
		"return shown(row);\n\t\t\t\t}, ctx),\n\t\t\tremove",
		"sign-in",
	],
	["a link needs its secret", "store.ts", "matchesHash(secret, row.hash)", "true", "sign-in"],
	[
		"only the app itself goes on with a used link",
		"sign-in.ts",
		"found.items.some(({ signIn }) => signIn === me.signIn)",
		"true",
		"sign-in",
	],
	[
		"a start signs in nobody to what they can't read",
		"sign-in.ts",
		"named === null || !(await mayRead(await ctx.get(Things, {}), person, targetOf(app), ctx))",
		"named === null",
		"sign-in",
	],
	["an app has one sign-in", "sign-in.ts", "await flow.revokeIdentity(identity, ctx);", "", "sign-in"],
	[
		"a start that meets Remove leaves no sign-in",
		"sign-in.ts",
		"if (still !== null && !still.gone) return done.issued.token;",
		"return done.issued.token;",
		"sign-in",
	],
	[
		"Remove ends the sign-in",
		"my-apps.ts",
		"await this.#flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, BACKGROUND_CONTEXT);",
		"",
		"sign-in",
	],
	[
		"a removed person's apps go",
		"store.ts",
		"for (const app of theirs) tx.delete(apps, { app });\n\t\t\t\t\tif (theirs",
		"if (theirs",
		"sign-in",
	],
	[
		"a Windows file is its person's",
		"downloads.ts",
		'me?.kind === "person" && app?.person === me.person',
		"true",
		"sign-in",
	],
	["the Mac's address is no way to a Windows app", "downloads.ts", ' || app.system !== "macos"', "", "sign-in"],
	[
		"the Mac's address needs the secret",
		"store.ts",
		"return row !== undefined && epochNow() < row.linkUntil ? shown(row) : null;",
		"return shown((row ?? (await tx.get(apps, { app })))!);",
		"sign-in",
	],
	["a computer only with Use", "my-apps.ts", "checkMachine(machine, caller, given);", "", "install"],
	[
		"only what the person may read",
		"my-apps.ts",
		"if (!(await mayRead(this.#things, this.#person, target, ctx))) throw noTarget();",
		"",
		"install",
	],
	["people only", "my-apps.ts", '(principal.kind === "person" ? ADMITTED : NOT_A_PERSON)', "ADMITTED", "install"],
	[
		"another's app can't be removed",
		"store.ts",
		"row === undefined || row.person !== person",
		"row === undefined",
		"install",
	],
	[
		"another's app can't be renewed",
		"my-apps.ts",
		"row === null || row.person !== this.#person",
		"row === null",
		"install",
	],
	[
		"a launcher's words never hold the secret",
		"computers.ts",
		'return secret === "" ? text : text.replaceAll(secret, "…");',
		"return text;",
		"install",
	],
	[
		"the folder with the start goes",
		"computers.ts",
		"await env.remove(folder, { recursive: true, force: true }, context).catch(() => {});",
		"",
		"install",
	],
	["the folder with the start is the user's alone", "computers.ts", "umask 077 && ", "", "install"],
	[
		"an app is not opened over a connection",
		"computers.ts",
		'"--install", folder]',
		'"--install", folder, "--open"]',
		"install",
	],
	[
		"a failed install leaves no app",
		"my-apps.ts",
		"else await this.#store.remove({ app, person: this.#person }, BACKGROUND_CONTEXT);",
		"",
		"install",
	],
	[
		"an unsure install stays in the list",
		"my-apps.ts",
		"if (error instanceof Unsure) await this.#store.note",
		"if (false) await this.#store.note",
		"install",
	],
	["one thing at a time", "my-apps.ts", "if (this.#busy.has(app))", "if (false)", "install"],
	[
		"app.json has no start on a Mac",
		"installer.ts",
		"json: appJson({ id, name, url }),",
		"json: appJson({ id, name, url, start }),",
		"install",
	],
	[
		"a relay's address is never an app's",
		"address.ts",
		'page?.protocol === "https:" && hosts.has(page.host)',
		'page?.protocol === "https:"',
		"files",
	],
	["loopback is for the Pi's own computer", "my-apps.ts", "at?.isOwn === true ? ", "", "address"],
	[
		"what was deleted ends its apps",
		"cleanup.ts",
		"if (gone.length > 0) await store.gone({ apps: gone }, ctx);",
		"",
		"cleanup",
	],
	[
		"an archived place's apps stay",
		"cleanup.ts",
		"for (const { workspace } of standing) places.delete(workspace);",
		"for (const { workspace, archived } of standing) if (!archived) places.delete(workspace);",
		"cleanup",
	],
	[
		"a download nobody fetched goes",
		"cleanup.ts",
		"await store.remove({ app, person }, ctx);\n\t\t\t\tcontinue;",
		"",
		"cleanup",
	],
	[
		"a link elsewhere stays in the window",
		"window-guard.tsx",
		"if (stay !== undefined) redirect(stay);",
		"",
		"window",
	],
	[
		"what was deleted shows no other place",
		"window-view.tsx",
		"last.screen === screen && last.focus !== null && isAbove(focus, last)",
		"false",
		"window",
	],
	[
		"what can't be shown is covered",
		"window-guard.tsx",
		'if (!isGone && page.kind !== "failed") return null;',
		"return null;",
		"window",
	],
	[
		"signed out says so in the window",
		"signed-out.ts",
		'addEventListener("DOMContentLoaded"',
		'addEventListener("never"',
		"window",
	],
	[
		"the start is in no history",
		"sign-in-page.ts",
		"location.replace(answer.open)",
		"location.assign(answer.open)",
		"window",
	],
];

const only = process.argv[2] ?? "";
let survived = 0;
for (const [name, file, find, replace, test] of RULES.filter(([name]) => name.includes(only))) {
	const copy = mkdtempSync(join(tmpdir(), "desktop-apps-mutation-"));
	for (const entry of readdirSync(root))
		if (/\.(ts|tsx|css|json|md)$/.test(entry)) cpSync(join(root, entry), join(copy, entry));
	cpSync(join(root, "test"), join(copy, "test"), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
	const source = readFileSync(join(copy, file), "utf8");
	if (source.split(find).length !== 2) throw new Error(`${name}: its line is not in ${file} exactly once`);
	writeFileSync(
		join(copy, file),
		source.replace(find, () => replace),
	);
	const args = ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register"];
	const ran = spawnSync(process.execPath, [...args, "--test", "--test-timeout=15000", `test/${test}.test.ts`], {
		cwd: copy,
		encoding: "utf8",
		timeout: 180_000,
	});
	const failed = [...ran.stdout.matchAll(/^\s*✖ (.*) \([\d.]+ms\)$/gm)].map(([, title]) => title);
	const isCaught = failed.length > 0;
	if (!isCaught) survived++;
	console.log(`${isCaught ? "caught  " : "SURVIVED"} ${name}${isCaught ? `: ${failed[0]}` : ""}`);
	rmSync(copy, { recursive: true, force: true });
}
process.exitCode = survived === 0 ? 0 : 1;
