// Desktop apps in a person's own settings: every app they installed, where it is and how it stands, a new sign-in for one
// that is signed out, and Remove, which asks first.

import { announce, Button, IconButton } from "@earendil-works/elanor-react";
import {
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	type Hold,
	NotAvailable,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { HandedOver } from "./handed.tsx";
import styles from "./install.module.css";
import { messages } from "./messages.ts";
import { type Asks, OthersAsk } from "./others-ask.tsx";
import { type AppRow, type HandedApp, isPhone, MyDesktopApps } from "./own.ts";
import type { HeldApps } from "./use-computers.ts";

/** The section's name: its segment in the address. */
export const APPS_SECTION = "desktop-apps";

const APPS = ["apps"] as const;

/** The section (see the file's head). */
export function AppsSection() {
	const hold: Hold<typeof MyDesktopApps, typeof APPS> = useHeld(MyDesktopApps, {}, APPS);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Apps apps={hold.held} />;
	}
}

function Apps({ apps }: { readonly apps: HeldApps }) {
	const { t } = useMessages(messages);
	const [said, setSaid] = useState<string>();
	const note = useRef<HTMLDivElement>(null);
	const { rows } = apps.data.apps;
	const say = (text: string) => {
		setSaid(text);
		// The row and its button are gone: the focus goes to what is said of it.
		note.current?.focus();
		if (note.current !== null) announce(text, note.current);
	};
	return (
		<div className={styles.apps} data-desktop-apps-list="">
			<RowNote>{t(rows.length === 0 ? "noApps" : "appsHint")}</RowNote>
			<div className={styles.said} data-desktop-apps-said="" ref={note} tabIndex={-1}>
				{said === undefined ? null : <RowNote>{said}</RowNote>}
			</div>
			<RowList>
				{rows.toReversed().map((row) => (
					<App apps={apps} key={row.app} row={row} say={say} />
				))}
			</RowList>
			{SYSTEMS.filter((system) => rows.some((row) => !row.connected && row.system === system)).map((system) => (
				<RowNote data={{ "data-desktop-apps-how": system }} key={system}>
					{t(HOW[system])}
				</RowNote>
			))}
		</div>
	);
}

const SYSTEMS = ["windows", "macos", "ios", "android"] as const;

/** What a computer or phone runs, as its row says it. */
const NAMED = {
	...{ windows: "Windows", macos: "macOS", phone: undefined, ios: "iPhone", android: "Android" },
} as const;

/** How an app is removed on its computer, where the Pi doesn't reach. */
const HOW = {
	windows: "howWindows",
	macos: "howMac",
	phone: "howPhone",
	ios: "howIphone",
	android: "howAndroid",
} as const;

/** How an app stands, and whether a new sign-in helps it. */
function standOf(row: AppRow, now: number) {
	if (row.gone) return { state: "stateGone", isOut: false } as const;
	if (row.state === "installing") return { state: "stateInstalling", isOut: false } as const;
	if (row.state === "unsure") return { state: "stateUnsure", isOut: true } as const;
	if (row.state === "shared") return { state: "stateShared", isOut: false } as const;
	if (row.lastUsedAt !== null) return { state: "stateIn", isOut: false } as const;
	if (row.state === "download" && !row.fetched)
		return { state: isPhone(row.system) ? "stateScan" : "stateFetch", isOut: true } as const;
	if (row.opensUntil > now) return { state: "stateWaiting", isOut: false } as const;
	if (!row.opened) return { state: "stateLate", isOut: row.renewable } as const;
	return { state: "stateOut", isOut: true } as const;
}

function App({
	apps,
	row,
	say,
}: {
	readonly apps: HeldApps;
	readonly row: AppRow;
	readonly say: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const action = useAction(apps);
	const [now] = useState(() => Date.now());
	const [handed, setHanded] = useState<HandedApp>();
	const [asks, setAsks] = useState<Asks>();
	const { app, name, computer } = row;
	const { state, isOut } = standOf(row, now);
	const stands = state === "stateIn" ? t(state, row.lastUsedAt ?? 0) : t(state);
	const where =
		computer === null
			? [t(isPhone(row.system) ? "phone" : "download"), NAMED[row.system]].filter(Boolean).join(", ")
			: t("onComputer", computer);
	const renew = async (knowing?: string) => {
		const known = knowing === undefined ? {} : { knowing };
		const result = await action.run((ctx) => apps.plain.renew({ app, ...known }, ctx));
		if (result.kind !== "done") return;
		setAsks(result.value.kind === "asks" ? result.value : undefined);
		if (result.value.kind !== "asks") setHanded(result.value);
	};
	const remove = async (ctx: Parameters<HeldApps["plain"]["remove"]>[1]) => {
		const { icon, why } = await apps.plain.remove({ app }, ctx);
		if (icon === "gone") say(t("removed", name));
		else
			say(
				why === undefined
					? t(row.state === "shared" ? "removedShared" : "removedIcon", name, t(HOW[row.system]))
					: t("removedWhy", name, text(why)),
			);
	};
	return (
		<>
			<ValueRow
				control={
					<ConfirmPopover
						act={t("remove")}
						data={{ "data-desktop-apps-ask": app }}
						onConfirm={remove}
						text={
							row.connected && computer !== null
								? t("removeOn", computer)
								: t(row.state === "shared" ? "removeShared" : "removeThere", t(HOW[row.system]))
						}
						title={t("removeAsk", name)}
						trigger={
							<IconButton aria-label={t("removeOf", name)} data-desktop-apps-remove={app}>
								<DeleteIcon />
							</IconButton>
						}
					/>
				}
				data={{ "data-desktop-apps-app": app, "data-desktop-apps-state": state }}
				description={`${where} · ${stands}`}
				label={name}
			/>
			{!isOut && action.error === undefined && handed === undefined && asks === undefined ? null : (
				<li className={styles.below}>
					{/* Under the row: beside a long line a phone has no room for it. */}
					{isOut ? (
						<Button
							aria-label={t("newSignInOf", name)}
							className={styles.again}
							data-desktop-apps-renew={app}
							density="compact"
							hierarchy="secondary"
							onClick={() => void renew()}
							pending={action.pending}
						>
							{t(isPhone(row.system) ? "addAgain" : "newSignIn")}
						</Button>
					) : null}
					<ErrorLine text={action.error} />
					{asks === undefined ? null : (
						<OthersAsk
							asks={asks}
							key={asks.users.key}
							onNo={() => setAsks(undefined)}
							onYes={() => void renew(asks.users.key)}
							pending={action.pending}
						/>
					)}
					{handed === undefined ? null : (
						<HandedOver
							again={() => void renew()}
							handed={handed}
							key={handed.kind === "windows" ? handed.url : handed.app}
							pending={action.pending}
							system={row.system}
						/>
					)}
				</li>
			)}
		</>
	);
}
