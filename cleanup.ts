// What goes with a person, with what an app shows, and with a computer. A person's apps go in the step the things layer
// runs for them. Nothing tells a plugin that a thing was deleted, so the others are looked for: when the plugin starts
// and every hour. Until then an app of a deleted thing says that it is gone, and signs in its own person at most.

import {
	type Ctx,
	contribute,
	type FacetHost,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	sleep,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { PersonsRemoved, Things } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import type { AppId } from "./own.ts";
import { desktopAppsPlugin } from "./plugin.ts";
import { DESKTOP_APP, LINK_MS } from "./sign-in.ts";
import { AppsStore } from "./store.ts";

const EVERY_MS = 60 * 60_000;

/** Serves the clean-up on `host`; `everyMs` is another time in tests. */
export function serveCleanup(host: FacetHost<PiRoamPrincipal>, everyMs = EVERY_MS): void {
	contribute(host, desktopAppsPlugin.id("cleanup"), (self) => {
		const store = self.get(AppsStore, {});
		self.contribute(PersonsRemoved, async (persons: readonly PersonId[], ctx) => {
			await store.forget({ persons: [...persons] }, ctx);
		});
		self.onLive(async (ctx) => {
			await store.interrupted({}, ctx);
			for (;;) {
				await lookAround(ctx).catch((error: unknown) => {
					if (ctx.abortSignal?.aborted !== true) reportError("desktop-apps: looking for what is gone", error, ctx);
				});
				await sleep(everyMs, ctx);
			}
		});
	});
}

/**
 * Ends the apps whose place or thing was deleted, notes the computers that are no longer connected, and drops the
 * downloads nobody fetched while they could be.
 */
export async function lookAround(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await ctx.get(AppsStore, {});
	const things = await ctx.get(Things, {});
	const flow = await ctx.get(SignInFlow, {});
	const kinds = new Map<string, Promise<boolean>>();
	const isThere = (thing: string) => {
		const known = kinds.get(thing) ?? things.kindOf({ thing: thing as ThingId }, ctx).then((kind) => kind !== null);
		kinds.set(thing, known);
		return known;
	};
	const gone: AppId[] = [];
	const machines = new Set<string>();
	const places = new Map<WorkspaceId, AppId[]>();
	let after: string | undefined;
	do {
		const page = await store.apps.all.page({}, 200, ctx, after === undefined ? {} : { after });
		for (const { app, person, workspace, thing, machine, gone: isGone, ...row } of page.items) {
			if (row.state === "download" && !row.fetched && row.createdAt < Date.now() - LINK_MS.download) {
				await store.remove({ app, person }, ctx);
				continue;
			}
			if (machine !== "" && !(await isThere(machine))) machines.add(machine);
			if (isGone) continue;
			if (thing !== "" && !(await isThere(thing))) gone.push(app);
			else places.set(workspace, [...(places.get(workspace) ?? []), app]);
		}
		after = page.next;
	} while (after !== undefined);
	// It leaves out the places that were removed; an archived one may come back.
	const standing = await things.archivedOf({ workspaces: [...places.keys()] }, ctx);
	for (const { workspace } of standing) places.delete(workspace);
	gone.push(...[...places.values()].flat());
	if (gone.length > 0) await store.gone({ apps: gone }, ctx);
	for (const app of gone) await flow.revokeIdentity({ provider: DESKTOP_APP, subject: app }, ctx);
	if (machines.size > 0) await store.disconnected({ machines: [...machines] }, ctx);
}
