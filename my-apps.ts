// A person's own apps (`MyDesktopApps`): installing one on a connected computer or handing it out, its new sign-in and
// its end. Whether they may read what it shows and use the computer is asked anew at every call.

import {
	allow,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	callerKeyOf,
	constant,
	deny,
	epochNow,
	type FacetHost,
	forbidden,
	isChordError,
	type MessageData,
	NO_TIME,
	type PersonId,
	type PiRoamPrincipal,
	type Self,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Http, PublicAddresses, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	type MachineHost,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { appOrigin, hostOrigin } from "./address.ts";
import { newAppId } from "./app-file.ts";
import { cleanName } from "./app-name.ts";
import { findSystem, installOn, uninstallOn } from "./computers.ts";
import type { AppTarget } from "./contract.ts";
import { installer, uninstaller } from "./installer.ts";
import { macLauncher, windowsLauncher } from "./launchers.ts";
import { messages } from "./messages.ts";
import { type AppId, type AppRow, type AppSystem, type Handed, MAC_PATH, MyDesktopApps, WINDOWS_PATH } from "./own.ts";
import { BadPicture, checkedIcon, type IconPictures } from "./png.ts";
import { refused, Unsure, wordsOf } from "./said-error.ts";
import { DESKTOP_APP, newLink } from "./sign-in.ts";
import { AppsStore, type StoredApp } from "./store.ts";
import { mayRead, targetOf } from "./targets.ts";

const PEOPLE_ONLY = "desktop-apps: people only";
const ADMITTED = constant(allow({}));
const NOT_A_PERSON = constant(deny(PEOPLE_ONLY, messages.message("peopleOnly")));

/** How long a computer that may be off is waited for: for a look, and before its app is given up as not removable. */
const LOOK_MS = 15_000;
const REACH_MS = 30_000;

/** What a new app is made of, as the page sends it. */
type NewApp = AppTarget & { readonly name: string; readonly icon: readonly Uint8Array[] };

/** Serves `MyDesktopApps` on `host`. */
export function serveMine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		MyDesktopApps,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden(PEOPLE_ONLY);
			const mine = new MyApps(principal.person, self);
			const store = self.get(AppsStore, {});
			const signIns = self.get(SignIns, {});
			const { person } = principal;
			const apps = self.list("apps", [[store.apps.ofPerson, { person }]]);
			const signedIn = self.list("sign-ins", [[signIns.rows.ofPersonByLastUse, { person }]]);
			return {
				apps: self.derive([apps.value, signedIn.value], ([mine, { rows }]) => {
					const used = new Map(
						rows.filter(({ provider }) => provider === DESKTOP_APP).map((row) => [row.subject, row.lastUsedAt]),
					);
					return { ...mine, rows: mine.rows.map((app) => shown(app, used.get(app.app) ?? null)) };
				}),
				computer: (args, ctx) => mine.computer(args, ctx),
				reach: async (_args, ctx) => ({ others: mine.reachable(ctx) }),
				install: ({ machine, ...app }, ctx) => mine.install(app, machine, ctx),
				download: ({ system, instead, ...app }, ctx) => mine.download(app, system, instead, ctx),
				renew: ({ app }, ctx) => mine.renew(app, ctx),
				remove: ({ app }, ctx) => mine.remove(app, ctx),
			};
		},
		{ admit: (_params, principal) => (principal.kind === "person" ? ADMITTED : NOT_A_PERSON) },
	);
}

/** App `app` as its person's list shows it, its sign-in last used at `lastUsedAt`. */
function shown(app: StoredApp, lastUsedAt: AppRow["lastUsedAt"]): AppRow {
	const { workspace, thing } = targetOf(app);
	return {
		...{ app: app.app, name: app.name, workspace, thing: thing ?? null, system: app.system },
		...{ computer: app.computer === "" ? null : app.computer, connected: app.machine !== "" },
		...{ state: app.state, fetched: app.fetched, opensUntil: app.linkUntil, gone: app.gone },
		...{ createdAt: app.createdAt, lastUsedAt },
	};
}

/** A connected computer its person may use now. */
type Computer = { readonly host: MachineHost; readonly name: string; readonly isOwn: boolean };

/** One person's apps. */
class MyApps {
	readonly #person: PersonId;
	readonly #things;
	readonly #store;
	readonly #flow;
	readonly #signIns;
	readonly #machines;
	readonly #router;
	readonly #addresses;
	readonly #runtime;
	/** The apps something is being done to: the next one is refused, never run beside it. */
	readonly #busy = new Set<AppId>();

	constructor(person: PersonId, self: Self) {
		this.#person = person;
		this.#things = self.get(Things, {});
		this.#store = self.get(AppsStore, {});
		this.#flow = self.get(SignInFlow, {});
		this.#signIns = self.get(SignIns, {});
		this.#machines = self.registry(MachineConnections);
		this.#router = self.registry(Http);
		this.#addresses = self.registry(PublicAddresses);
		this.#runtime = self.registry(ServerRuntime);
	}

	/** Whether another computer can open this Pi, asked by the page behind `ctx`. */
	reachable(ctx: Ctx): boolean {
		return hostOrigin(this.#piAddresses(ctx)) !== undefined;
	}

	async computer(
		{ workspace, machine }: { readonly workspace: AppTarget["workspace"]; readonly machine: MachineId },
		ctx: Ctx,
	) {
		await this.#mayUse(workspace, machine, ctx);
		try {
			const at = await this.#reach(workspace, machine, withAbortSignal(AbortSignal.timeout(LOOK_MS), ctx));
			const { kind } = await findSystem(at.host, ctx);
			const system = kind === "old" ? "macos" : kind;
			await this.#store.noteSystem({ machine, system }, ctx);
			return { system, online: true };
		} catch {
			ctx.abortSignal?.throwIfAborted();
			return { system: await this.#store.system({ machine }, ctx), online: false };
		}
	}

	async install(asked: NewApp, machine: MachineId, ctx: Ctx): Promise<Handed> {
		const { target, name, pictures } = await this.#checked(asked, ctx);
		await this.#mayUse(target.workspace, machine, ctx);
		const app = newAppId();
		return this.#alone(app, async () => {
			const at = await this.#reach(target.workspace, machine, ctx);
			const system = await this.#systemOf(at, ctx);
			const row = this.#row(app, target, name, system, this.#originFor(at, ctx));
			const { secret, link } = newLink("connected");
			const put = { ...row, machine, computer: at.name, state: "installing" as const };
			await this.#store.put({ row: put, icon: iconOf(pictures), link }, ctx);
			try {
				await this.#install(put, at.host, pictures, secret);
			} catch (error) {
				// Unsure: it may be there and may sign in, so it stays in the list, to be removed or tried again.
				if (error instanceof Unsure) await this.#store.note({ app, state: "unsure" }, BACKGROUND_CONTEXT);
				else await this.#store.remove({ app, person: this.#person }, BACKGROUND_CONTEXT);
				throw saidOf(error, at.name);
			}
			await this.#store.note({ app, state: "installed" }, BACKGROUND_CONTEXT);
			return { kind: "installed", app, computer: at.name };
		});
	}

	async download(asked: NewApp, system: AppSystem, instead: AppId | undefined, ctx: Ctx): Promise<Handed> {
		const { target, name, pictures } = await this.#checked(asked, ctx);
		const origin = this.#originFor(undefined, ctx);
		const before = instead === undefined ? null : await this.#store.one({ app: instead }, ctx);
		const isUnused =
			before?.person === this.#person && before.state === "download" && !before.fetched && !before.gone;
		const app = isUnused ? before.app : newAppId();
		return this.#alone(app, async () => {
			const row = this.#row(app, target, name, system, origin);
			await this.#store.put({ row, icon: iconOf(pictures) }, ctx);
			return this.#handedOut(row, ctx);
		});
	}

	renew(app: AppId, ctx: Ctx): Promise<Handed> {
		return this.#alone(app, async () => {
			const row = await this.#own(app, ctx);
			if (row.gone) throw refused("what the app showed is gone", messages.message("targetGone"));
			if (!(await mayRead(this.#things, this.#person, targetOf(row), ctx))) throw noTarget();
			// A computer that isn't connected any more gets the same app as a download: it takes its own place there.
			if (row.machine === "") return this.#handedOut(row, ctx);
			const machine = row.machine as MachineId;
			await this.#mayUse(row.workspace, machine, ctx);
			const at = await this.#reach(row.workspace, machine, ctx);
			const { secret, link } = newLink("connected");
			await this.#store.link({ app, link }, ctx);
			const pictures = new Map((await this.#store.icon({ app }, ctx)).map(({ size, png }) => [size, png] as const));
			await this.#store.note({ app, state: "installing" }, BACKGROUND_CONTEXT);
			try {
				await this.#install(row, at.host, pictures, secret);
			} catch (error) {
				const state = error instanceof Unsure ? "unsure" : row.state;
				await this.#store.note({ app, state }, BACKGROUND_CONTEXT);
				throw saidOf(error, at.name);
			}
			await this.#store.note({ app, state: "installed" }, BACKGROUND_CONTEXT);
			return { kind: "installed", app, computer: at.name };
		});
	}

	remove(app: AppId, ctx: Ctx): Promise<{ icon: "gone" | "there"; why?: MessageData }> {
		return this.#alone(app, async () => {
			// The row first: a start under way finds it gone and takes its own sign-in back.
			const row = await this.#store.remove({ app, person: this.#person }, ctx);
			if (row === null) throw noSuchApp();
			await this.#flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, BACKGROUND_CONTEXT);
			if (row.machine === "") return { icon: "there" };
			const machine = row.machine as MachineId;
			try {
				await this.#mayUse(row.workspace, machine, ctx);
				const { host } = await this.#reach(
					row.workspace,
					machine,
					withAbortSignal(AbortSignal.timeout(REACH_MS), BACKGROUND_CONTEXT),
				);
				await uninstallOn(host, row.system, await uninstaller(row.system), app, BACKGROUND_CONTEXT);
				return { icon: "gone" };
			} catch (error) {
				return { icon: "there", why: wordsOf(error) };
			}
		});
	}

	/** Puts app `row` on `host`. The person leaving the page meanwhile doesn't end it halfway. */
	async #install(row: StoredApp, host: MachineHost, pictures: IconPictures, secret: string): Promise<void> {
		await installOn(host, row.system, await installer(row, pictures, secret), secret, BACKGROUND_CONTEXT);
	}

	/** Hands app `row` out: a file or a command that installs it on the computer it is opened on. */
	async #handedOut(row: StoredApp, ctx: Ctx): Promise<Handed> {
		const { app } = row;
		if (row.system === "windows") {
			// Read now, so a plugin without it says so here and not in a browser's download.
			await windowsLauncher();
			const me = ctx.principal as PiRoamPrincipal | undefined;
			if (me?.kind !== "person" || me.signIn === undefined) {
				throw forbidden("desktop-apps: a download needs a sign-in", { message: messages.message("noSignIn") });
			}
			// Its link is made when it is fetched: only the file ever holds the secret.
			const { url } = await this.#signIns.urlToken({ signIn: me.signIn, path: `${WINDOWS_PATH}/${app}` }, ctx);
			return { kind: "windows", app, url };
		}
		await macLauncher();
		const { secret, link } = newLink("download");
		if (!(await this.#store.link({ app, link }, ctx))) throw noSuchApp();
		return { kind: "macos", app, command: `curl -fsSL '${row.origin}${MAC_PATH}/${app}.${secret}' | sh` };
	}

	async #checked({ workspace, thing, name, icon }: NewApp, ctx: Ctx) {
		const target = { workspace, thing };
		if (!(await mayRead(this.#things, this.#person, target, ctx))) throw noTarget();
		const cleaned = cleanName(name);
		if (cleaned === "") throw refused("an app needs a name", messages.message("noName"));
		try {
			return { target, name: cleaned, pictures: checkedIcon(icon) };
		} catch (error) {
			if (!(error instanceof BadPicture)) throw error;
			throw refused(`the icon is refused: ${error.message}`, messages.message("pictureRefused"));
		}
	}

	#row(app: AppId, { workspace, thing }: AppTarget, name: string, system: AppSystem, origin: string): StoredApp {
		return {
			...{ app, person: this.#person, name, workspace, thing: thing ?? "", system, origin },
			...{ machine: "", computer: "", state: "download", fetched: false },
			...{ linkUntil: NO_TIME, gone: false, createdAt: epochNow() },
		};
	}

	async #own(app: AppId, ctx: Context): Promise<StoredApp> {
		const row = await this.#store.one({ app }, ctx);
		if (row === null || row.person !== this.#person) throw noSuchApp();
		return row;
	}

	#piAddresses(ctx: Ctx) {
		return {
			admitted: ctx.admittedOrigin,
			hosts: this.#router.value.hosts,
			hosted: this.#addresses.value.find((address) => address.kind === "host")?.origin,
		};
	}

	/** The Pi's address for an app on computer `at`, or on any other. */
	#originFor(at: Computer | undefined, ctx: Ctx): string {
		return appOrigin(this.#piAddresses(ctx), at?.isOwn === true ? this.#runtime.value.listening()?.port : undefined);
	}

	/** Refuses unless the person has Use of `machine` in `workspace` now; the machine's name and kind there. */
	async #mayUse(workspace: AppTarget["workspace"], machine: MachineId, ctx: Context) {
		const caller = { kind: "person", person: this.#person } as const;
		const answer = await this.#things.answerOf({ workspace, thing: machine, callerKey: callerKeyOf(caller) }, ctx);
		const given = answer?.implements === Machine.name ? answer : undefined;
		checkMachine(machine, caller, given);
		// The rule let them in, so there is an answer.
		return given!;
	}

	/** Computer `machine`, whose use was asked for right before. */
	async #reach(workspace: AppTarget["workspace"], machine: MachineId, context: Context): Promise<Computer> {
		const { name, kind } = await this.#mayUse(workspace, machine, context);
		const reaching = reachMachine(this.#things, this.#machines.value, workspace, machine, context);
		const host = await awaitWithContext(reaching, context).catch(() => undefined);
		if (host === undefined) throw refused(`${name} can't be reached`, messages.message("unreachable", name));
		return { host, name, isOwn: kind === ThisDevice.name };
	}

	async #systemOf({ host, name }: Computer, ctx: Context): Promise<AppSystem> {
		const found = await findSystem(host, ctx);
		if (found.kind === "none") throw refused(`${name} is no Mac or PC`, messages.message("notASystem", name));
		if (found.kind === "old") {
			throw refused(`${name} runs macOS ${found.version}`, messages.message("tooOld", name, found.version));
		}
		return found.kind;
	}

	/** Runs `work` on app `app`, refused while something else is being done to it. */
	async #alone<T>(app: AppId, work: () => Promise<T>): Promise<T> {
		if (this.#busy.has(app)) throw refused("the app is busy", messages.message("busy"));
		this.#busy.add(app);
		try {
			return await work();
		} finally {
			this.#busy.delete(app);
		}
	}
}

const iconOf = (pictures: IconPictures) => [...pictures].map(([size, png]) => ({ size, png }));

const noTarget = () => refused("the person can't read that", messages.message("noTarget"));
const noSuchApp = () => refused("no such app of this person", messages.message("noSuchApp"));

/** Why an install failed, for its person: in a refusal's own words, else with the computer's name. */
function saidOf(error: unknown, computer: string) {
	if (error instanceof Unsure) {
		return refused(`the connection to ${computer} ended: ${error.message}`, messages.message("unsure", computer));
	}
	const why = error instanceof Error ? error.message : String(error);
	return isChordError(error)
		? error
		: refused(`could not install on ${computer}: ${why}`, messages.message("installFailed", computer, why));
}
