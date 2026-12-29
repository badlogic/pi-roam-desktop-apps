// The connected computers an app can go to from a place: those the person may use there, each asked once what it runs.
// One that runs neither Windows nor macOS is left out; one that is off stays, unless it is known to be neither.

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

/** The computers at `workspace`, by name; `isLooking` while one of them is still asked. */
export function useComputers(apps: HeldApps, workspace: WorkspaceId) {
	const machines = useMachines(workspace);
	const action = useAction(apps);
	const [seen, setSeen] = useState<ReadonlyMap<MachineId, Seen>>(new Map());
	const usable = useMemo(
		() => (machines.kind === "ready" ? machines.rows.filter(({ access }) => access === "use") : []),
		[machines],
	);
	const { computer } = apps.plain;
	const { overlap } = action;
	const asked = usable.map(({ machine }) => machine).join(" ");
	useEffect(() => {
		let isOver = false;
		for (const machine of asked === "" ? [] : (asked.split(" ") as MachineId[])) {
			void overlap((ctx) => computer({ workspace, machine }, ctx)).then((result) => {
				if (isOver) return;
				const answer = result.kind === "done" ? result.value : { system: null, online: false };
				setSeen((before) => new Map(before).set(machine, answer));
			});
		}
		return () => {
			isOver = true;
		};
	}, [asked, workspace, computer, overlap]);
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
