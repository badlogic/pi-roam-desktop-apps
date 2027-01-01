// Breaks the plugin's rules one by one, each in a copy of the plugin, and sees the test that proves the rule fail:
//
//     node scripts/mutations.mjs [<part of a rule's name>]        SHARD=1/2: every second rule, for two at once
//
// - "caught": a test said that something is wrong.
// - "waited": tests only ran out of time, which a slow machine does as well; the same tests passed unbroken right after.
// - "no result": they ran out of time unbroken too, or the file didn't run at all.
// - "SURVIVED": not proved by its test.
//
// Each `find` has to be in its file exactly once.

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
		'...linked(link), fetched: true, keyHash: "", keyUntil: NO_TIME',
		"...linked(link), fetched: true",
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
		" || !(await hasSignInFrom(person, app.linkMadeAt, ctx, signIn))",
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
		"void persons;",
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
	["a phone's key is used up", "store.ts", 'fetched: true, keyHash: "", keyUntil: NO_TIME', "fetched: true", "phone"],
	["a phone's link is good for an hour", "sign-in.ts", "phone: HOUR_MS }", "phone: DAY_MS }", "phone"],
	[
		"a phone's start that ran out brings nothing",
		"store.ts",
		"isGood(secret, row.hash) && epochNow() < row.linkUntil",
		"isGood(secret, row.hash)",
		"phone",
	],
	[
		"a phone's start needs its secret",
		"store.ts",
		"isGood(secret, row.hash) && epochNow() < row.linkUntil",
		"epochNow() < row.linkUntil",
		"phone",
	],
	[
		"a Mac's key is no phone's",
		"phone.ts",
		"!isPhone(app.system) || !(await isFetchable(app, ctx))",
		"!(await isFetchable(app, ctx))",
		"phone",
	],
	[
		"a phone's link dies with the sign-ins and what it shows",
		"phone.ts",
		"!isPhone(app.system) || !(await isFetchable(app, ctx))",
		"!isPhone(app.system)",
		"phone",
	],
	["the phone's page is in no frame", "phone.ts", "\"frame-ancestors 'none'\",", "", "phone"],
	[
		"an app's new sign-in is not one from before",
		"sign-in.ts",
		"createdAt <= at && signIn !== made",
		"createdAt <= at",
		"phone",
	],
	[
		"a phone's page brings its start again after a reload",
		"phone-page.ts",
		'sessionStorage.setItem("token", app.start);',
		"",
		"phone-page",
	],
	[
		"a phone's app is another than Pi's",
		"phone-page.ts",
		'id: location.origin + path + "/" + app',
		'id: location.origin + "/"',
		"phone-page",
	],
	["a phone's app has its own icon", "phone-page.ts", 'add("apple-touch-icon", small);', "", "phone-page"],
	["a phone's app signs in at its first start", "signed-out.ts", "location.replace(", "void (", "phone-page"],
	[
		"a phone's start leaves the address",
		"signed-out.ts",
		'history.replaceState(history.state, "", location.pathname + location.search);',
		"",
		"phone-page",
	],
	[
		"a phone's app says that the Pi is away",
		"signed-out.ts",
		'if (isAway) shown ??= cover("desktopAppsAway");',
		"",
		"phone-page",
	],
	[
		"a phone's app goes on once the Pi is there",
		"signed-out.ts",
		"if (isThere()) return shown?.remove();",
		"if (isThere()) return;",
		"phone-page",
	],
	[
		"a phone's app doesn't zoom in on a field",
		"signed-out.ts",
		'.content += ", maximum-scale=1"',
		'.content += ""',
		"phone-page",
	],
	[
		"a phone's app keeps clear of the bars",
		"window.module.css",
		"padding-block: env(safe-area-inset-top) env(safe-area-inset-bottom);",
		"",
		"phone-page",
	],
	["a phone's app waits for no manifest", "signed-out.ts", "document.head.append(policy);", "", "phone-page"],
	["the first release's store opens", "store.ts", "	bare: bool(),", "	bare: bool(),\n	more: str(),", "store"],
	[
		"Pi knows the provider before anything opens",
		"server.ts",
		"self.contribute(SignInProviders, desktopAppProvider);",
		'contribute(host, "badlogic.desktop-apps.late", (own) => own.contribute(SignInProviders, desktopAppProvider));',
		"sign-in",
	],
	[
		"a phone's start is another secret than its link's",
		"phone.ts",
		"isOwn ? undefined : made.secret;",
		"isOwn ? undefined : start;",
		"phone",
	],
	[
		"a phone's answer is kept nowhere",
		"phone.ts",
		'return { kind: "json", value, headers: NO_STORE };',
		'return { kind: "json", value, headers: { "Cache-Control": "max-age=60" } };',
		"phone",
	],
	[
		"the link's key leaves the address",
		"phone-page.ts",
		'history.replaceState(null, "", isInPi ? "#" + token : path);',
		"",
		"phone-page",
	],
	[
		"a phone's page asks nothing elsewhere",
		"phone-page.ts",
		"if (!isIphone && !isAndroid) return say(t.phoneOnly, t.phoneOnlyText);",
		"",
		"phone-page",
	],
	[
		"a phone's app says how it is removed",
		"window-guard.tsx",
		'phoneHere() === undefined ? "goneRemove" : "goneRemovePhone"',
		'"goneRemove"',
		"phone-page",
	],
	[
		"Pi's own app on an iPhone hands the page to Safari",
		"this-phone.ts",
		'url.replace(/^https:/, "x-safari-https:")',
		"url",
		"phone-page",
	],
	[
		"Pi's own app on Android opens the page in a new window",
		"this-phone.ts",
		'{ href: url, target: "_blank" }',
		"{ href: url }",
		"phone-page",
	],
	[
		"the phone in the hand comes first",
		"install-sheet.tsx",
		"const isHere = here !== undefined;",
		"const isHere = false;",
		"phone-page",
	],
	[
		"a computer shows a QR code",
		"handed.tsx",
		"const isHere = phoneHere() !== undefined;",
		"const isHere = true;",
		"phone-page",
	],
	[
		"an app on Android has no sign-in where its person has one",
		"phone.ts",
		'const isOwn = system === "android" && (await isThemself(app, ctx));',
		"const isOwn = false;",
		"phone",
	],
	[
		"another app's sign-in is not its person's",
		"phone.ts",
		"me.person === person && (await signedInApp(ctx)) === undefined",
		"me.person === person",
		"phone",
	],
	["an app takes nobody's place in a browser", "phone.ts", "!isOwn && isOther(app, ctx)", "false", "phone"],
	[
		"only its person gives up an app's own sign-in",
		"phone.ts",
		"app === null || !(await isThemself(app, ctx))",
		"app === null",
		"phone",
	],
	[
		"what is given up leaves no sign-in",
		"phone.ts",
		"await (await ctx.get(SignInFlow, {})).revokeIdentity({ provider: DESKTOP_APP, subject: app }, ctx);",
		"",
		"phone",
	],
	[
		"only the window shows in a frame",
		"phone.ts",
		"if (!isFramed || isWindow) return response;",
		"return response;",
		"phone",
	],
	["only this Pi frames its window", "phone.ts", "framers: [\"'self'\"],", 'framers: ["https:"],', "phone"],
	[
		"an app on Android has a scope of its own",
		"phone-page.ts",
		"scope: own,",
		'scope: location.origin + "/",',
		"phone-page",
	],
	[
		"no secret lies in Android's manifest",
		"phone-page.ts",
		"delete app.start;",
		'app.open += "&start=" + app.start;',
		"phone-page",
	],
	["one press installs on Android", "phone-page.ts", "shown.prompt();", "", "phone-page"],
	[
		"nothing offered gets the menu's steps",
		"phone-page.ts",
		"steps: isSamsung ? t.samsungSteps : t.chromeSteps,",
		"",
		"phone-page",
	],
	[
		"an older Pi isn't taken for one that moved",
		"phone-page.ts",
		'headers.get("content-type")?.startsWith("text/css")',
		"true",
		"phone-page",
	],
	["a page inside another app leads to Chrome", "phone-page.ts", "/; wv\\\\)/.test(agent)", "false", "phone-page"],
	[
		"a reload of an app on Android keeps its place",
		"phone-shell.ts",
		"if (!steps) return frameAt(at);",
		"return frameAt(open);",
		"phone-page",
	],
	["a reload leaves no dead steps behind", "phone-shell.ts", "history.go(-steps);", "", "phone-page"],
	[
		"an app on Android shows only a window of this Pi",
		"phone-shell.ts",
		"url?.origin === location.origin && ",
		"url && ",
		"phone-page",
	],
	[
		"no Install as app in an app's own window",
		"install-hold.tsx",
		'if (page.kind === "app" && page.app.id === WindowApp) return null;',
		"",
		"sheet",
	],
	["a phone is one with Desktop site on too", "phone-page.ts", "/Android|Linux armv8/", "/Android/", "phone-page"],
	[
		"an old Pi app is known by the mark it lacks",
		"this-phone.ts",
		"return !(await caches.has(PI_MOVED_MARK).catch(() => false));",
		"return false;",
		"phone-page",
	],
	[
		"a newer Pi app's new window is no old one",
		"this-phone.ts",
		"return !(await caches.has(PI_MOVED_MARK).catch(() => false));",
		"return true;",
		"phone-page",
	],
	[
		"the install page knows an old Pi app too",
		"phone-page.ts",
		"if (isApp && !isInPi && !(await caches",
		"if (false && !(await caches",
		"phone-page",
	],
	["a widget hears of its size once it has loaded", "window-view.tsx", " ref={tellSizes}", "", "widget-size"],
	[
		"only what has a view becomes an app",
		"worth-window.ts",
		" && page.views.length > 0 && !isConfiguration(page)",
		"",
		"sheet",
	],
	["an iPhone's steps are above the Share sheet", "phone-page.ts", "isHigh: true", "isHigh: false", "phone-page"],
	["in Radius's frame a phone gets a new tab", "this-phone.ts", "window.parent !== window", "false", "phone-page"],
	[
		"a manifest's address stays below Android's limit",
		"phone-page.ts",
		"[144, 5], [144, 5, 72]])",
		"[144, 5]])",
		"phone-page",
	],
	["Pi 1.12 keeps the row in Share", "web.tsx", "if (TabMenuActions === undefined)", "if (false)", "sheet"],
	[
		"an old Pi app's link leads to the thing itself",
		"old-pi-app.tsx",
		"links.href(shown)",
		'links.href(shown, { kind: "settings" })',
		"phone-page",
	],
	[
		"where the Pi hasn't moved this app goes first",
		"old-pi-app.tsx",
		"moved === false ?",
		"moved === undefined ?",
		"phone-page",
	],
	[
		"an app on an iPhone leads to Safari",
		"phone-page.ts",
		"if (navigator.standalone) return",
		"if (false) return",
		"phone-page",
	],
	[
		"nothing is said to be in a newer Pi app's way",
		"phone-page.ts",
		"if (isApp) return say(app.name, t.androidText, { steps: t.chromeSteps });",
		"",
		"phone-page",
	],
];

const only = process.argv[2] ?? "";
const [shard, shards] = (process.env.SHARD ?? "1/1").split("/").map(Number);
const count = { caught: 0, waited: 0, "no result": 0, SURVIVED: 0 };

/** Runs `test` in `copy`, or only its tests `names`: each test that failed, and whether it only ran out of time. */
function run(copy, test, names = []) {
	const patterns = names.map((name) => `--test-name-pattern=${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
	const args = ["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register"];
	const ran = spawnSync(
		process.execPath,
		[...args, "--test", "--test-timeout=60000", ...patterns, `test/${test}.test.ts`],
		{ cwd: copy, encoding: "utf8", timeout: 600_000, killSignal: "SIGKILL" },
	);
	// What failed comes once more at the end, each with why.
	const [, failing = ""] = ran.stdout.split("✖ failing tests:");
	const failed = failing
		.split(/^test at /m)
		.slice(1)
		.map((each) => ({
			name: /^✖ (.*) \([\d.]+ms\)$/m.exec(each)?.[1] ?? "?",
			isLate: /test timed out after|Promise resolution is still pending/.test(each),
			isAsserted: each.includes("AssertionError"),
		}));
	// A whole file that failed says something only by an assertion (its last check, that nothing was reported): else it
	// didn't run.
	const said = failed.filter(({ name, isAsserted }) => isAsserted || !name.endsWith(".test.ts"));
	return { failed: said, isBroken: ran.status !== 0 && said.length === 0 };
}

for (const [name, file, find, replace, test] of RULES.filter(
	([name], at) => name.includes(only) && at % shards === shard - 1,
)) {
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
	const { failed, isBroken } = run(copy, test);
	const said = failed.find(({ isLate }) => !isLate);
	let result = failed.length === 0 && !isBroken ? "SURVIVED" : said ? "caught" : "no result";
	if (result === "no result" && !isBroken) {
		writeFileSync(join(copy, file), source);
		const again = run(
			copy,
			test,
			failed.map(({ name }) => name),
		);
		if (again.failed.length === 0 && !again.isBroken) result = "waited";
	}
	count[result]++;
	console.log(`${result.padEnd(9)} ${name}${failed.length > 0 ? `: ${(said ?? failed[0]).name}` : ""}`);
	rmSync(copy, { recursive: true, force: true });
}
console.log(JSON.stringify(count));
process.exitCode = count.SURVIVED + count["no result"] === 0 ? 0 : 1;
