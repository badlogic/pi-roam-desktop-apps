// Who else gets at the files of a connected computer. An installed app keeps its start, and later its sign-in, in its
// person's own folder there: whoever may use the computer through the Pi, or have an agent work on it, can read them and
// be that person. So an install asks first, and this is what it asks about.
//
// It is what holds now: a role given later counts from then on, and nobody is told. And it knows this Pi alone, not who
// sits at the computer or reaches it another way.

import {
	arr,
	bool,
	type CallerKey,
	callerKeyOf,
	type FacetHost,
	lit,
	method,
	obj,
	PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	type Static,
	str,
	union,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Gives, NEW_AGENTS, RolePersons, Things } from "@earendil-works/pi-roam/v1/server";
import { foldersNow, inFolders, PlaceFoldersOf } from "@earendil-works/pi-roam/v1/server/files";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { desktopAppsPlugin } from "./plugin.ts";

/** Who gets at a computer's files besides its person: other people (by id, sorted), or only the person's own agents. */
export const ComputerUsers = union([
	obj({ kind: lit("known"), others: arr(PersonId), agents: bool() }),
	obj({ kind: lit("unknown") }),
]);
export type ComputerUsers = Static<typeof ComputerUsers>;

/** Asks who gets at machine `machine` besides person `person`; `folders`: where the apps' files lie on it. */
export const ComputerUsersOf = desktopAppsPlugin.local("computer-users", {
	version: 1,
	params: {},
	members: { ask: method(obj({ machine: MachineId, person: PersonId, folders: arr(str()) }), ComputerUsers) },
});

/** How many questions a look may take, some seconds' worth: a Pi with more places times people says that it can't tell. */
const QUESTIONS_MAX = 200_000;

/** Serves `ComputerUsersOf` on `host`. */
export function serveComputerUsers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ComputerUsersOf, () => ({
		ask: async ({ machine, person, folders: apps }, ctx) => {
			const things = await ctx.get(Things, {});
			let left = QUESTIONS_MAX;
			const ticksOf = async (workspace: WorkspaceId, thing: string, callerKey: CallerKey) => {
				if (left-- === 0) throw new Error("too many places and people to look through");
				return (await things.answerOf({ workspace, thing: thing as MachineId, callerKey }, ctx))?.ticks;
			};
			const answersOf = async (workspace: WorkspaceId, callerKey: CallerKey) =>
				until((await ctx.get(Gives, { workspace, callerKey })).answers, () => true, ctx);
			try {
				const places: { readonly workspace: WorkspaceId; readonly isSession: boolean }[] = [];
				const open: WorkspaceId[] = [PI_WORKSPACE];
				for (let at = open.pop(); at !== undefined; at = open.pop()) {
					const place = await ctx.get(Workspace, { workspace: at });
					if (at === PI_WORKSPACE) places.push({ workspace: await things.pi({}, ctx), isSession: false });
					const { rows, moreAfter } = await until(place.children, () => true, ctx);
					if (moreAfter) throw new Error("a place has more in it than it tells");
					for (const { workspace, kind, leaf } of rows) {
						places.push({ workspace, isSession: kind === SessionWorkspace.name });
						if (!leaf) open.push(workspace);
					}
				}
				const server = callerKeyOf({ kind: "server" });
				const having: typeof places = [];
				for (const place of places)
					if ((await ticksOf(place.workspace, machine, server)) !== undefined) having.push(place);

				const everyone = await until(
					(await ctx.get(RolePersons, { workspace: PI_WORKSPACE })).persons,
					() => true,
					ctx,
				);
				const others = everyone
					.filter((each) => each !== person)
					.map((each) => ({ person: each, key: keyOf(each) }));
				const found = new Set<PersonId>();
				const readers = new Map<WorkspaceId, PersonId[]>();
				for (const other of others) {
					for (const { workspace } of having) {
						const ticks = await ticksOf(workspace, machine, other.key);
						if (ticks?.includes("use")) {
							found.add(other.person);
							break;
						}
						if (ticks?.includes("read"))
							readers.set(workspace, [...(readers.get(workspace) ?? []), other.person]);
					}
				}
				// Who only sees a computer reads the folders its sessions work in there.
				for (const [workspace, persons] of readers) {
					const folders = await foldersNow(await ctx.get(PlaceFoldersOf, { workspace, machine }), ctx);
					if (apps.some((app) => inFolders(folders, app)) || folders.some((each) => inFolders(apps, each)))
						for (const each of persons) found.add(each);
				}
				// Whoever may write to a session's agents has them read it. They work where their session is, or where a
				// role was given to them.
				let agents = false;
				for (const { workspace } of having) {
					if (agents) break;
					const gives = await answersOf(workspace, NEW_AGENTS);
					agents = gives[machine]?.ticks.includes("work") === true;
				}
				for (const { workspace } of places.filter(({ isSession }) => isSession)) {
					// A session is the workspace of the same id.
					const agent = callerKeyOf({ kind: "agent", session: workspace as unknown as SessionId });
					const gives = await answersOf(workspace, agent);
					let works = gives[machine]?.ticks.includes("work") === true;
					const [chat] = Object.entries(gives).find(([, { kind }]) => kind === AgentKind.name) ?? [];
					const asking: PersonId[] = [];
					for (const other of others)
						if (chat !== undefined && !found.has(other.person))
							if ((await ticksOf(workspace, chat, other.key))?.includes("send")) asking.push(other.person);
					for (const place of asking.length === 0 || works ? [] : having)
						works ||= (await ticksOf(place.workspace, machine, agent))?.includes("work") === true;
					if (!works) continue;
					agents = true;
					for (const each of asking) found.add(each);
				}
				return { kind: "known", others: [...found].sort(), agents };
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError("desktop-apps: looking who gets at a computer", error, ctx);
				return { kind: "unknown" };
			}
		},
	}));
}

const keyOf = (person: PersonId) => callerKeyOf({ kind: "person", person });
