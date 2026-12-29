// The connected computers an app can go to from a place: those the person may use there, each asked once what it runs.
// One that runs neither Windows nor macOS is left out; one that is off stays, unless it is known to be neither, and is
// asked again until it answers.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type Held, useAction } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useEffect, useMemo, useState } from "react";
import type { AppSystem, MyDesktopApps, Users } from "./own.ts";

/** The person's apps, held. */
export type HeldApps = Held<typeof MyDesktopApps, readonly ["apps"]>;

/** A computer to choose. */
export type ComputerChoice = {
	readonly machine: MachineId;
	readonly name: string;
	/** What it runs; `undefined` while it is asked, `null` for one that is off and was never seen. */
	readonly system: AppSystem | null | undefined;
	readonly isOnline: boolean;
	/** Who else gets at its files, once it answered. */
	readonly users: Users["who"] | undefined;
};

type Seen = { readonly system: AppSystem | "none" | null; readonly online: boolean; readonly users?: Users };

/** How long after its last answer a computer that is off is asked again. */
const AGAIN_MS = 10_000;

/**
 * The computers at `workspace`, by name; `isLooking` while one of them is asked for the first time. A new `round` asks
 * all of them again: something failed, so what is known may not hold.
 */
export function useComputers(apps: HeldApps, workspace: WorkspaceId, round: number) {
	const machines = useMachines(workspace);
	const action = useAction(apps);
	const [seen, setSeen] = useState<ReadonlyMap<MachineId, Seen>>(new Map());
	const usable = useMemo(
		() => (machines.kind === "ready" ? machines.rows.filter(({ access }) => access === "use") : []),
		[machines],
	);
	const { computer } = apps.plain;
	const { overlap } = action;
	// With its status: the Pi hears by itself of some that come and go.
	const asked = usable.map(({ machine, status }) => `${machine}:${status}`).join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new round is a reason to ask again, whatever its number.
	useEffect(() => {
		let isOver = false;
		const timers = new Set<ReturnType<typeof setTimeout>>();
		const ask = async (machine: MachineId) => {
			const result = await overlap((ctx) => computer({ workspace, machine }, ctx));
			if (isOver) return;
			const answer = result.kind === "done" ? result.value : { system: null, online: false };
			setSeen((before) => new Map(before).set(machine, answer));
			if (!answer.online && answer.system !== "none") later(machine);
		};
		const later = (machine: MachineId) => {
			const timer = setTimeout(() => {
				timers.delete(timer);
				// Nobody looks at a page in the background: it waits on.
				if (document.hidden) later(machine);
				else void ask(machine);
			}, AGAIN_MS);
			timers.add(timer);
		};
		for (const each of asked === "" ? [] : asked.split(" "))
			void ask(each.slice(0, each.lastIndexOf(":")) as MachineId);
		return () => {
			isOver = true;
			for (const timer of timers) clearTimeout(timer);
		};
	}, [asked, round, workspace, computer, overlap]);
	return useMemo(() => {
		const computers = usable.flatMap(({ machine, name }): ComputerChoice[] => {
			const found = seen.get(machine);
			if (found?.system === "none") return [];
			return [{ machine, name, system: found?.system, isOnline: found?.online === true, users: found?.users?.who }];
		});
		return {
			computers,
			isLooking: machines.kind === "loading" || computers.some(({ system }) => system === undefined),
		};
	}, [usable, seen, machines.kind]);
}
