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
		'{ hash: "", linkMadeAt: NO_TIME, linkUntil: NO_TIME, opened }',
		"{ opened }",
		"sign-in",
	],
	["a link runs out", "store.ts", "const isInTime = epochNow() < row.linkUntil;", "const isInTime = true;", "sign-in"],
	["a link needs its secret", "store.ts", "!isGood(secret, row.hash)", "false", "sign-in"],
	[
		"only the app itself goes on with a used link",
		"sign-in.ts",
		"own?.app === app && own.person === person",
		"own?.person === person",
		"sign-in",
	],
	[
		"a start signs in nobody to what they can't read",
		"sign-in.ts",
		"named === null || !(await mayRead(await ctx.get(Things, {}), person, targetOf(app), ctx))",
		"named === null",
		"sign-in",
	],
	[
		"an app has one sign-in",
		"sign-in.ts",
		"if (before !== signIn) await signIns.revoke({ person, signIn: before }, ctx);",
		"void before;",
		"sign-in",
	],
	["a start that meets Remove leaves no sign-in", "sign-in.ts", "still === null || still.gone || ", "", "sign-in"],
	[
		"Remove ends the sign-in",
		"my-apps.ts",
		"await this.#flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, BACKGROUND_CONTEXT);",
		"",
		"sign-in",
	],
	["a removed person's apps go", "store.ts", "for (const app of theirs) tx.delete(apps, { app });", "", "sign-in"],
	[
		"a Windows file is its person's",
		"downloads.ts",
		'me?.kind === "person" && app?.person === me.person',
		"true",
		"sign-in",
	],
	["the Mac's address needs its key", "store.ts", "isGood(secret, row.keyHash) && ", "", "sign-in"],
	["a command's key runs out", "store.ts", " && epochNow() < row.keyUntil;", ";", "sign-in"],
	[
		"a command is fetched once",
		"store.ts",
		'origin, fetched: true, keyHash: "", keyUntil: NO_TIME',
		"origin, fetched: true",
		"sign-in",
	],
	[
		"two fetches at once get one file",
		"store.ts",
		"if (secret !== undefined && !isKeyed(row, secret)) return false;",
		"",
		"sign-in",
	],
	[
		"a look at a command uses nothing up",
		"downloads.ts",
		'if (request.method !== "GET") return ONLY_GET;\n\tconst key',
		"const key",
		"sign-in",
	],
	[
		"a link needs a sign-in from before it",
		"sign-in.ts",
		" || !(await hasSignInFrom(person, app.linkMadeAt, ctx))",
		"",
		"sign-in",
	],
	["a sign-in made since the link doesn't count", "sign-in.ts", "createdAt <= at", "true", "sign-in"],
	[
		"all of a person's sign-ins are looked through",
		"sign-in.ts",
		"after = page.next;",
		"after = undefined;",
		"sign-in",
	],
	[
		"a download needs a sign-in from before it",
		"downloads.ts",
		" || !(await hasSignInFrom(app.person, app.handedAt, ctx))",
		"",
		"sign-in",
	],
	[
		"a link stays good in a browser signed in otherwise",
		"sign-in.ts",
		"if (ctx.principal !== undefined && !isOwn) return OTHER;",
		"",
		"sign-in",
	],
	[
		"that browser is told so",
		"sign-in-page.ts",
		"else if (answer.other) say(t.other, t.otherText, false);",
		"",
		"window",
	],
	[
		"a fetch goes by the Pi's address now",
		"downloads.ts",
		"const files = await installer(app, origin,",
		"const files = await installer(app, app.origin,",
		"address",
	],
	[
		"a command goes by the Pi's address now",
		"downloads.ts",
		"downloadScript(template, await installer(app, origin,",
		"downloadScript(template, await installer(app, app.origin,",
		"address",
	],
	[
		"a new sign-in goes by the Pi's address now",
		"my-apps.ts",
		"// Where the Pi answers now: its address may have changed since the app was installed.\n\t\t\tconst origin = this.#originFor(at, ctx);",
		"const { origin } = row;",
		"address",
	],
	["no more than 100 apps", "store.ts", "if (count >= APPS_MAX) return false;", "", "install"],
	[
		"others who use a computer are asked about",
		"my-apps.ts",
		"if (asks !== undefined) return asks;\n\t\t\tconst origin",
		"const origin",
		"install",
	],
	[
		"so for a new sign-in",
		"my-apps.ts",
		"if (asks !== undefined) return asks;\n\t\t\t// Where",
		"// Where",
		"install",
	],
	["a yes is to those it was asked about", "my-apps.ts", "knowing === users.key", "knowing !== undefined", "install"],
	[
		"not telling counts as others",
		"my-apps.ts",
		'if (users.kind === "unknown") return { who: "unknown", names: [], more: 0, key: "unknown" };',
		'if (users.kind === "unknown") return { who: "nobody", names: [], more: 0, key: "" };',
		"install",
	],
	[
		"nobody is named whom the person doesn't meet there",
		"my-apps.ts",
		"if (await mayRead(this.#things, person, { workspace }, ctx)) names.push(name);",
		"names.push(name);",
		"install",
	],
	[
		"a computer's users at every place count",
		"computer-users.ts",
		"if (!leaf) open.push(workspace);",
		"",
		"computer-users",
	],
	[
		"who writes to agents that work there counts",
		"computer-users.ts",
		"for (const each of asking) found.add(each);",
		"",
		"computer-users",
	],
	[
		"who reads the folders there counts",
		"computer-users.ts",
		"for (const each of persons) found.add(each);",
		"",
		"computer-users",
	],
	[
		"Remove ends the app before the computer answers",
		"my-apps.ts",
		"await this.#flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, BACKGROUND_CONTEXT);",
		'if (row.machine !== "") await uninstallOn((await this.#reach(row.workspace, row.machine as MachineId, REACH_MS, BACKGROUND_CONTEXT)).host, row.system, await uninstaller(row.system), app, BACKGROUND_CONTEXT);\n\t\tawait this.#flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, BACKGROUND_CONTEXT);',
		"install",
	],
	[
		"a move to a place above is no thing that went",
		"window-view.tsx",
		"!wentUp && isThere && (",
		"!wentUp && (",
		"window",
	],
	[
		"Remove waits for an install under way",
		"my-apps.ts",
		"if (under !== undefined) await awaitWithContext(under, soon).catch(() => undefined);",
		"",
		"install",
	],
	[
		"a computer has a deadline",
		"computers.ts",
		"return await awaitWithContext(work(limited), limited);",
		"return await work(limited);",
		"deadlines",
	],
	[
		"the age of a folder is by the computer's clock",
		"computers.ts",
		"listed.value.find(({ name }) => name === own)?.mtimeMs",
		"Date.now()",
		"deadlines",
	],
	[
		"the icon of a download never opened goes",
		"cleanup.ts",
		"if (bare.length > 0) await store.bare({ apps: bare }, ctx);",
		"",
		"cleanup",
	],
	["the icon of one that was opened stays", "cleanup.ts", "!row.opened && ", "", "cleanup"],
	[
		"a download handed out again waits again",
		"cleanup.ts",
		"Math.max(row.createdAt, row.handedAt)",
		"row.createdAt",
		"cleanup",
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
		"env.remove(folder, { recursive: true, force: true }, ctx),",
		"Promise.resolve(ctx),",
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
	["one thing at a time", "my-apps.ts", "if (this.#busy.has(app)) throw", "if (false) throw", "install"],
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
	[
		"an app ends itself, no other",
		"sign-in.ts",
		"if (signIn === me.signIn) return",
		"if (provider === DESKTOP_APP) return",
		"sign-in",
	],
	[
		"a browser is no app that is removed",
		"sign-in.ts",
		"return own?.provider === DESKTOP_APP ?",
		"return own ?",
		"sign-in",
	],
	[
		"an app removed on its computer goes from the list",
		"sign-in.ts",
		"await (await ctx.get(AppsStore, {})).remove(own, ctx);",
		"",
		"sign-in",
	],
	[
		"an app removed on its computer is signed out",
		"sign-in.ts",
		"await (await ctx.get(SignInFlow, {})).revokeIdentity({ provider: DESKTOP_APP, subject: own.app }, ctx);",
		"",
		"sign-in",
	],
	[
		"the launcher hears when the Pi was not told",
		"sign-in-page.ts",
		'location.hash = isDone ? "done" : "failed";',
		'location.hash = "done";',
		"window",
	],
	[
		"an uninstall from the Pi says that it knows",
		"computers.ts",
		'pi-app.exe`, "--uninstall", app, "--known"]',
		'pi-app.exe`, "--uninstall", app]',
		"install",
	],
	["so on a Mac", "computers.ts", '/uninstall.sh`, app, "--known"]', "/uninstall.sh`, app]", "install"],
	[
		"how to remove an app is said where the Pi doesn't reach",
		"apps-section.tsx",
		"!row.connected && row.system === system",
		"row.system === system",
		"sheet",
	],
	["what is gone says how its app is removed", "window-guard.tsx", "isGone && !isElsewhere", "false", "window"],
	[
		"an app installs none",
		"my-apps.ts",
		"await checkMakes(ctx);\n\t\t\t\t\treturn mine.install",
		"return mine.install",
		"sign-in",
	],
	[
		"an app downloads none",
		"my-apps.ts",
		"await checkMakes(ctx);\n\t\t\t\t\treturn mine.download",
		"return mine.download",
		"sign-in",
	],
	[
		"an app renews none",
		"my-apps.ts",
		"await checkMakes(ctx);\n\t\t\t\t\treturn mine.renew",
		"return mine.renew",
		"sign-in",
	],
	["an app fetches no Windows file", "downloads.ts", "await checkMakes(ctx);", "", "sign-in"],
	["a sign-in that ended makes none", "sign-in.ts", "if (own === null) throw", "if (false) throw", "sign-in"],
	[
		"an app links no device",
		"sign-in.ts",
		"\tlinksDevices: false,\n",
		"\tlinksDevices: undefined as never,\n",
		"sign-in",
	],
	[
		"a computer that is away is said to be",
		"computers.ts",
		"if (isNoConnection(failure)) return new Unreachable(failure.message);",
		"",
		"deadlines",
	],
	[
		"a launcher that was never asked is no unsure one",
		"computers.ts",
		"if (isNoConnection(failure)) throw new Unreachable(failure.message);",
		"",
		"deadlines",
	],
	[
		"what no words tell is asked",
		"computers.ts",
		"return (await silence(host, context, deadlines)) ?? (error",
		"return (error",
		"deadlines",
	],
	["a computer is asked whether it is on", "computers.ts", "if (missing !== undefined) throw missing;", "", "install"],
	[
		"a phone is no Mac",
		"computers.ts",
		'return { kind: "none" };\n\t\tthrow',
		'return { kind: "macos" };\n\t\tthrow',
		"deadlines",
	],
	[
		"the computers are asked again after a failure",
		"install-sheet.tsx",
		"setFailures((count) => count + 1);",
		"",
		"sheet",
	],
	[
		"one that is off is asked again",
		"use-computers.ts",
		'if (!answer.online && answer.system !== "none") later(machine);',
		"",
		"sheet",
	],
	[
		"what is chosen on a phone comes right after the session",
		"install-sheet.tsx",
		"target.thing === first ? 1 : 2",
		"2",
		"sheet",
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
		killSignal: "SIGKILL",
	});
	const failed = [...ran.stdout.matchAll(/^\s*✖ (.*) \([\d.]+ms\)$/gm)].map(([, title]) => title);
	const isCaught = failed.length > 0;
	if (!isCaught) survived++;
	console.log(`${isCaught ? "caught  " : "SURVIVED"} ${name}${isCaught ? `: ${failed[0]}` : ""}`);
	rmSync(copy, { recursive: true, force: true });
}
process.exitCode = survived === 0 ? 0 : 1;
