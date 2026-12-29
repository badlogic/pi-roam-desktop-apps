// Putting an app on a connected computer and taking it off again. Everything a launcher needs goes into a new folder of
// its own on the computer, which is removed whatever happens: an app's start address lies in it. What depends on the app
// is in files; the command holds only the folder and the app's id.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	isChordError,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { APP_ID } from "./app-file.ts";
import { messages } from "./messages.ts";
import type { AppSystem } from "./own.ts";
import { refused, Unreachable, Unsure } from "./said-error.ts";

/** The lowest macOS the Mac launcher runs on. */
const MINIMUM_MACOS = 14;

/**
 * How long a computer may take, in milliseconds: for a short question, for one file, for a launcher's run, and for
 * tidying up after it. One that is switched off while it is asked answers nothing and says nothing.
 */
export const DEADLINES = { ask: 20_000, file: 120_000, launcher: 180_000, tidy: 10_000 };
type Deadlines = typeof DEADLINES;

/** How much longer than the command itself its answer may be on the way. */
const ANSWER_MS = 5_000;

/** The most of a launcher's output that is read: its answer is the last line. */
const ANSWER_MAX = 64 * 1024;

/** How old a folder left behind must be before it goes: until then its install may be under way. */
const LEFT_MS = 60 * 60_000;

/** What a computer runs, as far as apps are concerned; `old`: a Mac below the lowest macOS, and which it is. */
export type SystemFound =
	| { readonly kind: "windows" | "macos" | "none" }
	| { readonly kind: "old"; readonly version: string };

/** What the computer behind `host` runs. */
export async function findSystem(host: MachineHost, context: Context, deadlines = DEADLINES): Promise<SystemFound> {
	// Asked something first: a connection made once stands as made after the computer is gone.
	const missing = await silence(host, context, deadlines);
	if (missing !== undefined) throw missing;
	if (host.platform === "windows") return { kind: "windows" };
	const asked = ["/bin/sh", "-c", "uname -s; sw_vers -productVersion"];
	const { out, failure } = await tried(host.env, asked, deadlines.ask, context);
	if (failure !== undefined) {
		// It answers and has no such shell, as a phone: every Mac has.
		if (NEVER_STARTED.has(failure.code ?? "") && !(await silence(host, context, deadlines))) return { kind: "none" };
		throw await reasonOf(failure, host, context, deadlines);
	}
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
	deadlines = DEADLINES,
): Promise<void> {
	return inFolder(host, system, files, context, deadlines, async (folder) => {
		const command =
			system === "windows"
				? [`${folder}\\pi-app.exe`, "--install", folder]
				: ["/bin/sh", `${folder}/install.sh`, folder];
		await launcher(host.env, command, secret, context, deadlines);
	});
}

/** Removes app `app` from the computer behind `host`, also when nothing of it is there. */
export function uninstallOn(
	host: MachineHost,
	system: AppSystem,
	files: Files,
	app: string,
	context: Context,
	deadlines = DEADLINES,
): Promise<void> {
	if (!APP_ID.test(app)) throw new Error("desktop-apps: no app's id");
	return inFolder(host, system, files, context, deadlines, async (folder) => {
		const command =
			system === "windows"
				? [`${folder}\\pi-app.exe`, "--uninstall", app, "--known"]
				: ["/bin/sh", `${folder}/uninstall.sh`, app, "--known"];
		await launcher(host.env, command, "", context, deadlines);
	});
}

/** Runs `work` in a new folder on the computer holding `files`, readable by its user alone; the folder goes afterwards. */
async function inFolder(
	host: MachineHost,
	system: AppSystem,
	files: Files,
	context: Context,
	deadlines: Deadlines,
	work: (folder: string) => Promise<void>,
): Promise<void> {
	const { env } = host;
	const slash = system === "windows" ? "\\" : "/";
	// Beside Pi's uploads: its own folder in the user's `%LOCALAPPDATA%`, wherever that is.
	const root =
		system === "windows"
			? `${host.uploads.replace(/[\\/][^\\/]+$/, "")}\\badlogic.desktop-apps`
			: `${host.home}/Library/Caches/badlogic.desktop-apps`;
	const name = crypto.randomUUID();
	const folder = `${root}${slash}${name}`;
	try {
		if (system === "windows") {
			done(await within(deadlines.ask, context, (ctx) => env.createDir(folder, { recursive: true }, ctx)));
		} else {
			// Files are written readable for everyone, so the folder has to be closed first.
			const made = ["/bin/sh", "-c", 'umask 077 && mkdir -p "$1"', "sh", folder];
			const { code, out } = await run(env, made, deadlines.ask, context);
			if (code !== 0) throw new Error(`no folder: ${out.trim()}`);
		}
		await removeOld(env, root, name, context, deadlines);
		for (const [file, bytes] of files) {
			const path = `${folder}${slash}${file}`;
			done(await within(deadlines.file, context, (ctx) => env.writeFile(path, bytes, ctx)));
		}
		await work(folder);
	} catch (error) {
		throw await reasonOf(error, host, context, deadlines);
	} finally {
		// Nobody hears of a failure here: the next install on this computer removes what is left.
		await within(deadlines.tidy, BACKGROUND_CONTEXT, (ctx) =>
			env.remove(folder, { recursive: true, force: true }, ctx),
		).catch(() => {});
	}
}

/**
 * Removes the folders of installs that ended halfway, when the connection did. Their age is counted from the folder
 * `own`, which was made just now: the computer's clock need not be the server's.
 */
async function removeOld(
	env: ExecutionEnv,
	root: string,
	own: string,
	context: Context,
	deadlines: Deadlines,
): Promise<void> {
	const listed = await within(deadlines.ask, context, (ctx) => env.listDir(root, ctx));
	const now = listed.ok ? listed.value.find(({ name }) => name === own)?.mtimeMs : undefined;
	if (!listed.ok || now === undefined) return;
	for (const { name, path, mtimeMs } of listed.value) {
		if (name === own || mtimeMs >= now - LEFT_MS) continue;
		await within(deadlines.tidy, context, (ctx) => env.remove(path, { recursive: true, force: true }, ctx));
	}
}

/** `work` for at most `ms`; also given up on when it doesn't heed its context, as a dead connection's doesn't. */
async function within<T>(ms: number, context: Context, work: (context: Context) => Promise<T>): Promise<T> {
	const signal = AbortSignal.timeout(ms);
	const limited = withAbortSignal(signal, context);
	try {
		return await awaitWithContext(work(limited), limited);
	} catch (error) {
		if (!signal.aborted || context.abortSignal?.aborted === true) throw error;
		throw new Unreachable("the computer stopped answering");
	}
}

/** Runs a launcher's `command`; throws why it failed in the launcher's words, or `Unsure`. */
async function launcher(
	env: ExecutionEnv,
	command: readonly string[],
	secret: string,
	context: Context,
	deadlines: Deadlines,
): Promise<void> {
	const { code, out, errors, failure } = await tried(env, command, deadlines.launcher, context);
	const answer = answerOf(out);
	if (answer?.ok === true) return;
	if (answer === undefined && failure !== undefined) {
		if (isNoConnection(failure)) throw new Unreachable(failure.message);
		if (NEVER_STARTED.has(failure.code ?? "")) throw new Error(without(secret, failure.message));
		// It started, and nobody knows how far it got.
		throw new Unsure(without(secret, String(failure)));
	}
	const said = answer?.error ?? (failure === undefined ? `${out.trim()} ${errors.trim()}`.trim() : failure.message);
	const why = without(secret, said === "" ? `exit code ${code}` : said).slice(-300);
	throw refused(`the launcher failed: ${why}`, messages.message("launcherFailed", why));
}

/**
 * How a connection that could not be made says so: Radius's relay by its message's key, SSH and pi-env in their own
 * words. Nothing was asked of the computer then. What isn't listed is found by asking again (`reasonOf`).
 */
const NO_CONNECTION = [
	/\bradius: (?:refused \()?(?:unreachable|machineOffline|connectFailed)\b/,
	/\bradius: the server's relay\b/,
	/\bssh: connect to host\b|\bNo route to host\b|\bNetwork is unreachable\b|\bCould not resolve hostname\b/,
	/\bConnection (?:refused|timed out)\b|\bpi-env did not answer within\b/,
];

function isNoConnection({ message }: { readonly message: string }): boolean {
	return NO_CONNECTION.some((words) => words.test(message));
}

/** The failures of a file operation that a computer answered with. */
const ANSWERED: ReadonlySet<string> = new Set([
	...["not_found", "permission_denied", "not_directory", "is_directory", "invalid", "not_supported"],
]);

/** Why the computer behind `host` says nothing to a small question; `undefined` when it answers. */
async function silence(host: MachineHost, context: Context, deadlines: Deadlines): Promise<Unreachable | undefined> {
	try {
		const info = await within(deadlines.ask, context, (ctx) => host.env.fileInfo(host.home, ctx));
		return info.ok || ANSWERED.has(info.error.code) ? undefined : new Unreachable(info.error.message);
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		return error instanceof Unreachable ? error : new Unreachable(String(error));
	}
}

/** `error` of something done on `host`; `Unreachable` when that is why: no text of a connection tells a person that. */
async function reasonOf(error: unknown, host: MachineHost, context: Context, deadlines: Deadlines): Promise<unknown> {
	if (error instanceof Unreachable || error instanceof Unsure || isChordError(error)) return error;
	const failure = error as { readonly message: string; readonly code?: string };
	if (isNoConnection(failure)) return new Unreachable(failure.message);
	if (ANSWERED.has(failure.code ?? "")) return error;
	return (await silence(host, context, deadlines)) ?? (error instanceof Error ? error : new Error(failure.message));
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

/** Runs `command` for at most `ms`: its exit code and the end of what it wrote. Throws when it could not run. */
async function run(env: ExecutionEnv, command: readonly string[], ms: number, context: Context): Promise<Ran> {
	const { failure, ...ran } = await tried(env, command, ms, context);
	if (failure !== undefined) throw new Error(failure.message);
	return ran;
}

/** `run`, which answers a failure beside what the command wrote until then. */
async function tried(
	env: ExecutionEnv,
	command: readonly string[],
	ms: number,
	context: Context,
): Promise<Ran & { readonly failure: { readonly code?: string; readonly message: string } | undefined }> {
	const wrote = { stdout: "", stderr: "" };
	const options = {
		timeout: ms / 1000,
		onOutput: (text: string, _context: Context, { stream }: { readonly stream: "stdout" | "stderr" }) => {
			wrote[stream] = (wrote[stream] + text).slice(-ANSWER_MAX);
		},
	};
	const ended = (code: number, failure?: { readonly code?: string; readonly message: string }) => ({
		...{ code, out: wrote.stdout, errors: wrote.stderr, failure },
	});
	try {
		const result = await within(ms + ANSWER_MS, context, (ctx) => env.exec(command, options, ctx));
		return result.ok ? ended(result.value.exitCode) : ended(-1, result.error);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		return ended(-1, error instanceof Error ? error : new Error(String(error)));
	}
}

/** Throws the error of a file operation that failed. */
function done(result: { readonly ok: true } | { readonly ok: false; readonly error: Error }): void {
	if (!result.ok) throw result.error;
}
