// Putting an app on a connected computer and taking it off again. Everything a launcher needs goes into a new folder of
// its own on the computer, which is removed whatever happens: an app's start address lies in it. What depends on the app
// is in files; the command holds only the folder and the app's id.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { APP_ID } from "./app-file.ts";
import { messages } from "./messages.ts";
import type { AppSystem } from "./own.ts";
import { refused, Unsure } from "./said-error.ts";

/** Why a command failed, as a computer's connection says it. */
type ExecutionError = Extract<Awaited<ReturnType<ExecutionEnv["exec"]>>, { readonly ok: false }>["error"];

/** The lowest macOS the Mac launcher runs on. */
const MINIMUM_MACOS = 14;

/** How long a question to a computer may take, and an install or its removal, in seconds. */
const ASK_SECONDS = 20;
const INSTALL_SECONDS = 180;

/** The most of a launcher's output that is read: its answer is the last line. */
const ANSWER_MAX = 64 * 1024;

/** How old a folder left behind must be before it goes: until then its install may be under way. */
const LEFT_MS = 60 * 60_000;

/** What a computer runs, as far as apps are concerned; `old`: a Mac below the lowest macOS, and which it is. */
export type SystemFound =
	| { readonly kind: "windows" | "macos" | "none" }
	| { readonly kind: "old"; readonly version: string };

/** What the computer behind `host` runs. */
export async function findSystem(host: MachineHost, context: Context): Promise<SystemFound> {
	if (host.platform === "windows") return { kind: "windows" };
	const { out } = await run(host.env, ["/bin/sh", "-c", "uname -s; sw_vers -productVersion"], ASK_SECONDS, context);
	const [system, version = ""] = out.trim().split("\n");
	if (system !== "Darwin") return { kind: "none" };
	return Number.parseInt(version, 10) >= MINIMUM_MACOS ? { kind: "macos" } : { kind: "old", version };
}

/** The files a launcher takes, by name. */
export type Files = ReadonlyMap<string, Uint8Array>;

/** Installs an app from `files` on the computer behind `host`, which runs `system`. `secret` never shows in a failure. */
export function installOn(
	host: MachineHost,
	system: AppSystem,
	files: Files,
	secret: string,
	context: Context,
): Promise<void> {
	return inFolder(host, system, files, context, async (folder) => {
		const command =
			system === "windows"
				? [`${folder}\\pi-app.exe`, "--install", folder]
				: ["/bin/sh", `${folder}/install.sh`, folder];
		await launcher(host.env, command, secret, context);
	});
}

/** Removes app `app` from the computer behind `host`, also when nothing of it is there. */
export function uninstallOn(
	host: MachineHost,
	system: AppSystem,
	files: Files,
	app: string,
	context: Context,
): Promise<void> {
	if (!APP_ID.test(app)) throw new Error("desktop-apps: no app's id");
	return inFolder(host, system, files, context, async (folder) => {
		const command =
			system === "windows"
				? [`${folder}\\pi-app.exe`, "--uninstall", app]
				: ["/bin/sh", `${folder}/uninstall.sh`, app];
		await launcher(host.env, command, "", context);
	});
}

/** Runs `work` in a new folder on the computer holding `files`, readable by its user alone; the folder goes afterwards. */
async function inFolder(
	host: MachineHost,
	system: AppSystem,
	files: Files,
	context: Context,
	work: (folder: string) => Promise<void>,
): Promise<void> {
	const { env } = host;
	const slash = system === "windows" ? "\\" : "/";
	// Beside Pi's uploads: its own folder in the user's `%LOCALAPPDATA%`, wherever that is.
	const root =
		system === "windows"
			? `${host.uploads.replace(/[\\/][^\\/]+$/, "")}\\badlogic.desktop-apps`
			: `${host.home}/Library/Caches/badlogic.desktop-apps`;
	const folder = `${root}${slash}${crypto.randomUUID()}`;
	try {
		if (system === "windows") {
			await done(env.createDir(folder, { recursive: true }, context));
		} else {
			// Files are written readable for everyone, so the folder has to be closed first.
			const made = ["/bin/sh", "-c", 'umask 077 && mkdir -p "$1"', "sh", folder];
			const { code, out } = await run(env, made, ASK_SECONDS, context);
			if (code !== 0) throw new Error(`no folder: ${out.trim()}`);
		}
		await removeOld(env, root, context);
		for (const [name, bytes] of files) await done(env.writeFile(`${folder}${slash}${name}`, bytes, context));
		await work(folder);
	} finally {
		// Nobody hears of a failure here: the next install on this computer removes what is left.
		await env.remove(folder, { recursive: true, force: true }, context).catch(() => {});
	}
}

/** Removes the folders of installs that ended halfway, when the connection did. */
async function removeOld(env: ExecutionEnv, root: string, context: Context): Promise<void> {
	const listed = await env.listDir(root, context);
	if (!listed.ok) return;
	for (const { path, mtimeMs } of listed.value) {
		if (mtimeMs < Date.now() - LEFT_MS) await env.remove(path, { recursive: true, force: true }, context);
	}
}

/** Runs a launcher's `command`; throws why it failed in the launcher's words, or `Unsure`. */
async function launcher(
	env: ExecutionEnv,
	command: readonly string[],
	secret: string,
	context: Context,
): Promise<void> {
	const { code, out, errors, failure } = await tried(env, command, INSTALL_SECONDS, context);
	const answer = answerOf(out);
	if (answer?.ok === true) return;
	// It started, and nobody knows how far it got.
	if (answer === undefined && failure !== undefined && !NEVER_STARTED.has(failure.code)) {
		throw new Unsure(without(secret, String(failure)));
	}
	const said = answer?.error ?? (failure === undefined ? `${out.trim()} ${errors.trim()}`.trim() : failure.message);
	const why = without(secret, said === "" ? `exit code ${code}` : said).slice(-300);
	throw refused(`the launcher failed: ${why}`, messages.message("launcherFailed", why));
}

/** The failures of a command that never ran. */
const NEVER_STARTED: ReadonlySet<string> = new Set(["spawn_error", "shell_unavailable"]);

/** What a launcher's output `out` answers: its last line, when it is one of the two answers. */
export function answerOf(out: string): { readonly ok: boolean; readonly error?: string } | undefined {
	const line = out.trim().split(/\r?\n/).at(-1) ?? "";
	try {
		const { ok, error } = JSON.parse(line) as { ok?: unknown; error?: unknown };
		if (ok === true) return { ok };
		return ok === false && typeof error === "string" ? { ok, error } : undefined;
	} catch {
		return undefined;
	}
}

function without(secret: string, text: string): string {
	return secret === "" ? text : text.replaceAll(secret, "…");
}

type Ran = { readonly code: number; readonly out: string; readonly errors: string };

/** Runs `command` for at most `seconds`: its exit code and the end of what it wrote. Throws when it could not run. */
async function run(env: ExecutionEnv, command: readonly string[], seconds: number, context: Context): Promise<Ran> {
	const { failure, ...ran } = await tried(env, command, seconds, context);
	if (failure !== undefined) throw failure;
	return ran;
}

/** `run`, which answers a failure beside what the command wrote until then. */
async function tried(
	env: ExecutionEnv,
	command: readonly string[],
	seconds: number,
	context: Context,
): Promise<Ran & { readonly failure: ExecutionError | undefined }> {
	const wrote = { stdout: "", stderr: "" };
	const result = await env.exec(
		command,
		{
			timeout: seconds,
			onOutput: (text, _context, { stream }) => {
				wrote[stream] = (wrote[stream] + text).slice(-ANSWER_MAX);
			},
		},
		context,
	);
	return {
		code: result.ok ? result.value.exitCode : -1,
		out: wrote.stdout,
		errors: wrote.stderr,
		failure: result.ok ? undefined : result.error,
	};
}

/** Throws the error of a file operation that failed. */
async function done(work: Promise<{ readonly ok: true } | { readonly ok: false; readonly error: Error }>) {
	const result = await work;
	if (!result.ok) throw result.error;
}
