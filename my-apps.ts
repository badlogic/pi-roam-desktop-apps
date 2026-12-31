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
import { Http, hashToken, People, PublicAddresses, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	type MachineHost,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { SignInFlow, SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { appOrigin, hostOrigin, otherOrigins } from "./address.ts";
import { newAppId } from "./app-file.ts";
import { cleanName } from "./app-name.ts";
import { ComputerUsersOf } from "./computer-users.ts";
import { findSystem, installOn, uninstallOn } from "./computers.ts";
import type { AppTarget } from "./contract.ts";
import { installer, uninstaller } from "./installer.ts";
import { macLauncher, windowsLauncher } from "./launchers.ts";
import { messages } from "./messages.ts";
import {
	type AppId,
	type AppRow,
	type AppSystem,
	type Handed,
	type HandedOut,
	isPhone,
	MAC_PATH,
	MyDesktopApps,
	PHONE_PATH,
	type Users,
	WINDOWS_PATH,
} from "./own.ts";
import { BadPicture, checkedIcon, type IconPictures } from "./png.ts";
import { hasWords, refused, Unreachable, Unsure, unreachable, wordsOf } from "./said-error.ts";
import { checkMakes, DESKTOP_APP, newLink } from "./sign-in.ts";
import { APPS_MAX, AppsStore, type StoredApp } from "./store.ts";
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
				install: async ({ machine, knowing, ...app }, ctx) => {
					await checkMakes(ctx);
					return mine.install(app, machine, knowing, ctx);
				},
				download: async ({ system, ...app }, ctx) => {
					await checkMakes(ctx);
					return mine.download(app, system, ctx);
				},
				renew: async ({ app, knowing }, ctx) => {
					await checkMakes(ctx);
					return mine.renew(app, knowing, ctx);
				},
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
		...{ state: app.state, fetched: app.fetched, gone: app.gone, opened: app.opened, renewable: !app.bare },
		// A command that waits to be fetched opens as well.
		...{ opensUntil: app.keyUntil > app.linkUntil ? app.keyUntil : app.linkUntil },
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
	readonly #people;
	readonly #users;
	/** What is being done to an app now: another install of it is refused, its removal waits. */
	readonly #busy = new Map<AppId, Promise<unknown>>();

	constructor(person: PersonId, self: Self) {
		this.#person = person;
		this.#things = self.get(Things, {});
		this.#store = self.get(AppsStore, {});
		this.#flow = self.get(SignInFlow, {});
		this.#signIns = self.get(SignIns, {});
		this.#machines = self.registry(MachineConnections);
		this.#router = self.registry(Http);
		this.#addresses = self.registry(PublicAddresses);
		this.#people = self.get(People, {});
		this.#runtime = self.registry(ServerRuntime);
		this.#users = self.get(ComputerUsersOf, {});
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
			const at = await this.#reach(workspace, machine, LOOK_MS, ctx);
			const { kind } = await findSystem(at.host, ctx);
			const system = kind === "old" ? "macos" : kind;
			await this.#store.noteSystem({ machine, system }, ctx);
			if (system === "none") return { system, online: true };
			return { system, online: true, users: await this.#usersOf(workspace, machine, at.host, system, ctx) };
		} catch {
			ctx.abortSignal?.throwIfAborted();
			return { system: await this.#store.system({ machine }, ctx), online: false };
		}
	}

	async install(asked: NewApp, machine: MachineId, knowing: string | undefined, ctx: Ctx): Promise<Handed> {
		const { target, name, pictures } = await this.#checked(asked, ctx);
		const app = newAppId();
		return this.#alone(app, async () => {
			const at = await this.#reach(target.workspace, machine, REACH_MS, ctx);
			const system = await this.#systemOf(at, ctx);
			const asks = await this.#asks(target.workspace, machine, at, system, knowing, ctx);
			if (asks !== undefined) return asks;
			const origin = this.#originFor(at, ctx);
			const { secret, link } = newLink("connected");
			const row = {
				...this.#row(app, target, name, system, origin),
				...{ machine, computer: at.name, state: "installing" as const },
			};
			await this.#add(row, pictures, ctx, link);
			try {
				await this.#install(row, origin, at.host, pictures, secret);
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

	async download(asked: NewApp, system: AppSystem | "phone", ctx: Ctx): Promise<HandedOut> {
		const { target, name, pictures } = await this.#checked(asked, ctx);
		const row = this.#row(newAppId(), target, name, system, this.#originFor(undefined, ctx));
		await this.#add(row, pictures, ctx);
		try {
			return await this.#handedOut(row, ctx);
		} catch (error) {
			await this.#store.remove({ app: row.app, person: this.#person }, BACKGROUND_CONTEXT);
			throw error;
		}
	}

	renew(app: AppId, knowing: string | undefined, ctx: Ctx): Promise<Handed> {
		return this.#alone(app, async () => {
			const row = await this.#own(app, ctx);
			if (row.gone) throw refused("what the app showed is gone", messages.message("targetGone"));
			if (row.bare) throw refused("the app was never opened in time", messages.message("neverOpened"));
			if (!(await mayRead(this.#things, this.#person, targetOf(row), ctx))) throw noTarget();
			// A computer that isn't connected any more gets the same app as a download: it takes its own place there.
			const { system } = row;
			if (row.machine === "" || isPhone(system)) return this.#handedOut(row, ctx);
			const machine = row.machine as MachineId;
			const at = await this.#reach(row.workspace, machine, REACH_MS, ctx);
			const asks = await this.#asks(row.workspace, machine, at, system, knowing, ctx);
			if (asks !== undefined) return asks;
			// Where the Pi answers now: its address may have changed since the app was installed.
			const origin = this.#originFor(at, ctx);
			const { secret, link } = newLink("connected");
			if (!(await this.#store.link({ app, link, origin }, ctx))) throw noSuchApp();
			const pictures = new Map((await this.#store.icon({ app }, ctx)).map(({ size, png }) => [size, png] as const));
			await this.#store.note({ app, state: "installing" }, BACKGROUND_CONTEXT);
			try {
				await this.#install(row, origin, at.host, pictures, secret);
			} catch (error) {
				const state = error instanceof Unsure ? "unsure" : row.state;
				await this.#store.note({ app, state }, BACKGROUND_CONTEXT);
				throw saidOf(error, at.name);
			}
			await this.#store.note({ app, state: "installed" }, BACKGROUND_CONTEXT);
			return { kind: "installed", app, computer: at.name };
		});
	}

	async remove(app: AppId, ctx: Ctx): Promise<{ icon: "gone" | "there"; why?: MessageData }> {
		// First what ends the app, whatever its computer does: the row with its link, so that a start under way finds it
		// gone and takes its own sign-in back, then the sign-in.
		const row = await this.#store.remove({ app, person: this.#person }, ctx);
		if (row === null) throw noSuchApp();
		await this.#flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, BACKGROUND_CONTEXT);
		const { system } = row;
		if (row.machine === "" || isPhone(system)) return { icon: "there" };
		try {
			// An install of it under way would put it back.
			const soon = withAbortSignal(AbortSignal.timeout(REACH_MS), BACKGROUND_CONTEXT);
			const under = this.#busy.get(app)?.then(NOTHING, NOTHING);
			if (under !== undefined) await awaitWithContext(under, soon).catch(() => undefined);
			return await this.#alone(app, async () => {
				const { host } = await this.#reach(row.workspace, row.machine as MachineId, REACH_MS, BACKGROUND_CONTEXT);
				await uninstallOn(host, system, await uninstaller(system), app, BACKGROUND_CONTEXT);
				return { icon: "gone" as const };
			});
		} catch (error) {
			return {
				icon: "there",
				why: wordsOf(error instanceof Unreachable ? unreachable(row.computer, error) : error),
			};
		}
	}

	/** Who else gets at the apps' files on `machine`, as the person is told. */
	async #usersOf(
		workspace: AppTarget["workspace"],
		machine: MachineId,
		host: MachineHost,
		system: AppSystem,
		ctx: Context,
	): Promise<Users> {
		const folders = dataFolders(host.home, system);
		const users = await this.#users.ask({ machine, person: this.#person, folders }, ctx);
		if (users.kind === "unknown") return { who: "unknown", names: [], more: 0, key: "unknown" };
		if (users.others.length === 0) return { who: users.agents ? "agents" : "nobody", names: [], more: 0, key: "" };
		// By name only who the person meets at the place anyway: they need not know who else is in this Pi.
		const names: string[] = [];
		const people = await this.#people.persons.ofIds.page({ persons: [...users.others] }, users.others.length, ctx);
		for (const { person, name } of people.items)
			if (await mayRead(this.#things, person, { workspace }, ctx)) names.push(name);
		const key = hashToken(users.others.join(" "));
		return { who: "others", names: names.sort(), more: users.others.length - names.length, key };
	}

	/** What the person has to know before an app goes to computer `at`, unless they were told of just these others. */
	async #asks(
		workspace: AppTarget["workspace"],
		machine: MachineId,
		{ host, name }: Computer,
		system: AppSystem,
		knowing: string | undefined,
		ctx: Context,
	): Promise<Extract<Handed, { readonly kind: "asks" }> | undefined> {
		const users = await this.#usersOf(workspace, machine, host, system, ctx);
		if (users.who === "nobody" || users.who === "agents" || knowing === users.key) return undefined;
		return { kind: "asks", computer: name, users };
	}

	/** Adds app `row` to the person's, unless they have as many as they may. */
	async #add(row: StoredApp, pictures: IconPictures, ctx: Context, link?: ReturnType<typeof newLink>["link"]) {
		const isAdded = await this.#store.add({ row, icon: iconOf(pictures), ...(link && { link }) }, ctx);
		if (!isAdded) throw refused(`the person has ${APPS_MAX} apps`, messages.message("tooMany", APPS_MAX));
	}

	/** Puts app `row` on `host`. The person leaving the page meanwhile doesn't end it halfway. */
	async #install(
		row: StoredApp,
		origin: string,
		host: MachineHost,
		pictures: IconPictures,
		secret: string,
	): Promise<void> {
		await installOn(
			host,
			row.system as AppSystem,
			await installer(row, origin, pictures, secret),
			secret,
			BACKGROUND_CONTEXT,
		);
	}

	/** Hands app `row` out: a file or a command that installs it on the computer it is opened on. */
	async #handedOut(row: StoredApp, ctx: Ctx): Promise<HandedOut> {
		const { app } = row;
		const origin = this.#originFor(undefined, ctx);
		if (isPhone(row.system)) {
			const { secret, link: key } = newLink("phone");
			if (!(await this.#store.hand({ app, at: key.madeAt, origin, key }, ctx))) throw noSuchApp();
			const [second] = otherOrigins(this.#router.value.hosts, origin);
			const path = `${PHONE_PATH}#${app}.${secret}`;
			return { kind: "phone", app, url: `${origin}${path}`, ...(second && { second: `${second}${path}` }) };
		}
		if (row.system === "windows") {
			// Read now, so a plugin without it says so here and not in a browser's download.
			await windowsLauncher();
			const me = ctx.principal as PiRoamPrincipal | undefined;
			if (me?.kind !== "person" || me.signIn === undefined) {
				throw forbidden("desktop-apps: a download needs a sign-in", { message: messages.message("noSignIn") });
			}
			if (!(await this.#store.hand({ app, at: epochNow(), origin }, ctx))) throw noSuchApp();
			const { url } = await this.#signIns.urlToken({ signIn: me.signIn, path: `${WINDOWS_PATH}/${app}` }, ctx);
			return { kind: "windows", app, url };
		}
		await macLauncher();
		// The command fetches the app and nothing else: what signs in is made as it is fetched.
		const { secret, link: key } = newLink("download");
		if (!(await this.#store.hand({ app, at: key.madeAt, origin, key }, ctx))) throw noSuchApp();
		return { kind: "macos", app, command: `curl -fsSL '${origin}${MAC_PATH}/${app}.${secret}' | sh` };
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

	#row(
		app: AppId,
		{ workspace, thing }: AppTarget,
		name: string,
		system: StoredApp["system"],
		origin: string,
	): StoredApp {
		return {
			...{ app, person: this.#person, name, workspace, thing: thing ?? "", system, origin },
			...{ machine: "", computer: "", state: "download", fetched: false, opened: false, gone: false, bare: false },
			...{ linkMadeAt: NO_TIME, linkUntil: NO_TIME, handedAt: NO_TIME, keyUntil: NO_TIME, createdAt: epochNow() },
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

	/** Computer `machine`, for a person who may use it now, waited for at most `ms`. */
	async #reach(
		workspace: AppTarget["workspace"],
		machine: MachineId,
		ms: number,
		context: Context,
	): Promise<Computer> {
		const { name, kind } = await this.#mayUse(workspace, machine, context);
		const limited = withAbortSignal(AbortSignal.timeout(ms), context);
		const reaching = reachMachine(this.#things, this.#machines.value, workspace, machine, limited);
		const host = await awaitWithContext(reaching, limited).catch((error: unknown) => {
			throw hasWords(error) ? error : unreachable(name, error);
		});
		if (host === undefined) throw unreachable(name);
		return { host, name, isOwn: kind === ThisDevice.name };
	}

	async #systemOf({ host, name }: Computer, ctx: Context): Promise<AppSystem> {
		const found = await findSystem(host, ctx).catch((error: unknown) => {
			throw saidOf(error, name);
		});
		if (found.kind === "none") throw refused(`${name} is no Mac or PC`, messages.message("notASystem", name));
		if (found.kind === "old") {
			throw refused(`${name} runs macOS ${found.version}`, messages.message("tooOld", name, found.version));
		}
		return found.kind;
	}

	/** Runs `work` on app `app`, refused while something else is being done to it. */
	async #alone<T>(app: AppId, work: () => Promise<T>): Promise<T> {
		if (this.#busy.has(app)) throw refused("the app is busy", messages.message("busy"));
		const working = work();
		this.#busy.set(app, working);
		try {
			return await working;
		} finally {
			this.#busy.delete(app);
		}
	}
}

/** Where a computer's apps keep what signs them in: the start, then what the browser of each saves. */
function dataFolders(home: string, system: AppSystem): string[] {
	if (system === "windows") return [`${home}\\AppData\\Local\\Pi Apps`];
	return ["Application Support/Pi Apps", "WebKit", "HTTPStorages"].map((folder) => `${home}/Library/${folder}`);
}

const NOTHING = () => undefined;
const iconOf = (pictures: IconPictures) => [...pictures].map(([size, png]) => ({ size, png }));

const noTarget = () => refused("the person can't read that", messages.message("noTarget"));
const noSuchApp = () => refused("no such app of this person", messages.message("noSuchApp"));

/** Why an install failed, for its person: in a refusal's own words, else with the computer's name. */
function saidOf(error: unknown, computer: string) {
	if (error instanceof Unreachable) return unreachable(computer, error);
	if (error instanceof Unsure) {
		return refused(`the connection to ${computer} ended: ${error.message}`, messages.message("unsure", computer));
	}
	const why = error instanceof Error ? error.message : String(error);
	return isChordError(error)
		? error
		: refused(`could not install on ${computer}: ${why}`, messages.message("installFailed", computer, why));
}
