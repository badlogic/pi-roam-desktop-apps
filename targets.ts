// What an app shows, on the server: from its stored row, and whether a person may read it now.

import { type Context, callerKeyOf, type PersonId, type Reference, type ThingId } from "@earendil-works/pi-roam/v1";
import type { Things } from "@earendil-works/pi-roam/v1/server";
import type { AppTarget } from "./contract.ts";
import type { StoredApp } from "./store.ts";

/** What `app` shows. */
export function targetOf({ workspace, thing }: Pick<StoredApp, "workspace" | "thing">): AppTarget {
	return { workspace, thing: thing === "" ? undefined : (thing as ThingId) };
}

/** Whether `person` is let in on `target` now. */
export async function mayRead(
	things: Reference<typeof Things>,
	person: PersonId,
	{ workspace, thing }: AppTarget,
	context: Context,
): Promise<boolean> {
	const callerKey = callerKeyOf({ kind: "person", person });
	return (await things.answerOf({ workspace, thing: thing ?? workspace, callerKey }, context)) !== null;
}
