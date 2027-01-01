// The Install as app sheet: what becomes an app, its name and icon, and the computer it goes to. A press on a computer
// installs; what happened takes the place of the form.

import { Button, Field, Input } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	ChoiceRow,
	ComputerIcon,
	ErrorLine,
	NotAvailable,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useHeld,
	useKindIcon,
	useLocate,
	useMessages,
	useNames,
	useNarrowViewport,
	useRegistry,
	useThings,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, meRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { isConfiguration, ThingPages, useDialog, useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { cleanName, NAME_MAX } from "./app-name.ts";
import { APPS_SECTION } from "./apps-section.tsx";
import type { Asked } from "./asked.ts";
import type { AppTarget } from "./contract.ts";
import { HandedOver } from "./handed.tsx";
import { FIRST_CHOICE, type IconChoice, IconControls, IconPreview, lookOf } from "./icon-choice.tsx";
import { iconPictures } from "./icon-draw.ts";
import styles from "./install.module.css";
import { messages } from "./messages.ts";
import { OldPiApp, useOldPiApp } from "./old-pi-app.tsx";
import { type Asks, OthersAsk } from "./others-ask.tsx";
import { type AppId, type AppSystem, type HandedApp, MyDesktopApps } from "./own.ts";
import { PhoneIcon } from "./phone-icon.tsx";
import { phoneHere } from "./this-phone.ts";
import { type HeldApps, useComputers } from "./use-computers.ts";
import { appTargetOf } from "./window-home.ts";

const APPS = ["apps"] as const;

/** The sheet for what was asked (see the file's head). */
export function InstallSheet({ asked, onClose }: { readonly asked: Asked; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const apps = useHeld(MyDesktopApps, {}, APPS);
	const located = useLocate(asked.target);
	if (!open) return null;
	const isRefused = apps.kind === "unavailable" || located.kind === "unavailable";
	const error = apps.kind === "failed" ? apps.error : located.kind === "failed" ? located.error : undefined;
	return (
		<SheetFrame onClose={sheet.close} title={t("install")}>
			<div className={styles.sheet} data-desktop-apps-sheet="">
				{isRefused ? <NotAvailable /> : null}
				<ErrorLine text={error} />
				{apps.kind === "ready" && located.kind === "ready" ? (
					<What apps={apps.held} asked={asked} close={sheet.close} />
				) : null}
			</div>
		</SheetFrame>
	);
}

/** What can become an app from here: its target, how it is named and its kind's icon. */
type Choice = { readonly target: AppTarget; readonly name: string; readonly kind: string };

/** Chooses between a session and the things in it, where there are any; else the target itself. */
function What({ apps, asked, close }: { readonly apps: HeldApps; readonly asked: Asked; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const located = useLocate(asked.target);
	const inside = useThings(asked.target.workspace, HERE);
	const pages = useRegistry(ThingPages);
	const narrow = useNarrowViewport();
	// Here, as a pick draws the form anew.
	const [isWhole, setWhole] = useState(false);
	const { target } = asked;
	const choices = useMemo((): readonly Choice[] => {
		if (located.kind !== "ready" || !("kind" in located.row) || !("name" in located.row)) return [];
		const { kind, name } = located.row;
		const own = {
			target: appTargetOf(target),
			name: names[target.kind === "thing" ? "thing" : "place"](kind, name),
			kind,
		};
		if (target.kind === "thing" || kind !== SessionWorkspace.name || inside.kind !== "ready") return [own];
		const things = inside.rows.flatMap((row): Choice[] => {
			const page = pages?.get(row.kind)?.value;
			if (!row.letIn || page === undefined || page.views.length === 0 || isConfiguration(page)) return [];
			return [
				{
					target: { workspace: target.workspace, thing: row.thing },
					name: names.thing(row.kind, row.name),
					kind: row.kind,
				},
			];
		});
		return [own, ...things];
	}, [located, target, inside, pages, names]);
	// The things of a session come after it: what is in view is chosen once it is there.
	const isWaiting = target.kind === "workspace" && asked.inView !== undefined && inside.kind === "loading";
	const [picked, setPicked] = useState(asked.inView ?? "");
	const chosen = choices.find((choice) => (choice.target.thing ?? "") === picked) ?? choices[0];
	if (chosen === undefined || isWaiting) return null;
	const what =
		choices.length < 2 ? null : narrow ? (
			<Choices
				choices={choices}
				chosen={chosen}
				first={asked.inView}
				isWhole={isWhole}
				pick={setPicked}
				showAll={() => setWhole(true)}
			/>
		) : (
			<RowList>
				<PickRow
					data={{ "data-desktop-apps-what": chosen.target.thing ?? "" }}
					label={t("what")}
					onPick={setPicked}
					options={choices.map(({ target, name }) => ({
						value: target.thing ?? "",
						label: target.thing === undefined ? t("wholePlace", name) : name,
					}))}
					presentation="dropdown"
					value={chosen.target.thing ?? ""}
				/>
			</RowList>
		);
	return <Form apps={apps} choice={chosen} close={close} key={chosen.target.thing ?? ""} what={what} />;
}

/** How many choices a phone shows at once. */
const SHOWN = 4;

/** The choices as rows, each with its whole width: on a phone a picker's one line is cut and passes for a caption. */
function Choices({
	choices,
	chosen,
	first,
	pick,
	isWhole,
	showAll,
}: {
	readonly choices: readonly Choice[];
	readonly chosen: Choice;
	/** The thing in view, which comes right after the session. */
	readonly first: string | undefined;
	readonly pick: (thing: string) => void;
	/** Whether all show, however many. */
	readonly isWhole: boolean;
	readonly showAll: () => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const rank = ({ target }: Choice) => (target.thing === undefined ? 0 : target.thing === first ? 1 : 2);
	const sorted = choices.toSorted((a, b) => rank(a) - rank(b));
	const shown = isWhole || sorted.length <= SHOWN ? sorted : sorted.slice(0, SHOWN - 1);
	return (
		<section className={styles.places} data-desktop-apps-choices="">
			<RowHeading>{t("whatToInstall")}</RowHeading>
			<RowList>
				{shown.map(({ target, name, kind }) => (
					<ChoiceRow
						Icon={iconOf(kind as never)}
						current={target.thing === chosen.target.thing}
						data={{ "data-desktop-apps-choice": target.thing ?? "" }}
						description={target.thing === undefined ? t("wholeSession") : undefined}
						key={target.thing ?? ""}
						name={name}
						onChoose={() => pick(target.thing ?? "")}
					/>
				))}
				{shown.length === sorted.length ? null : (
					<ActionRow
						data={{ "data-desktop-apps-more": "" }}
						label={t("moreChoices", sorted.length - shown.length)}
						onChoose={showAll}
						plain
					/>
				)}
			</RowList>
		</section>
	);
}

const HERE = { from: "here" } as const;

/** Where an app goes: a connected computer, or a download for a system. */
type Where =
	| { readonly kind: "computer"; readonly machine: MachineId; readonly name: string; readonly system: AppSystem }
	| { readonly kind: "download"; readonly system: AppSystem | "phone" };

function Form({
	apps,
	choice,
	what,
	close,
}: {
	readonly apps: HeldApps;
	readonly choice: Choice;
	readonly what: ReactNode;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const href = useModalRouteHref();
	const [name, setName] = useState(() => cleanName(choice.name));
	const [icon, setIcon] = useState<IconChoice>(FIRST_CHOICE);
	const change = useCallback((next: (before: IconChoice) => IconChoice) => setIcon(next), []);
	const action = useAction(apps);
	const [going, setGoing] = useState<Where>();
	const [handed, setHanded] = useState<{ readonly where: Where; readonly handed: HandedApp }>();
	const [asks, setAsks] = useState<{ readonly where: Where; readonly asks: Asks }>();
	const [failures, setFailures] = useState(0);
	const { workspace, thing } = choice.target;
	const go = async (where: Where, knowing?: string) => {
		setGoing(where);
		const { system } = where;
		const result = await action.run(async (ctx) => {
			const app = {
				...{ workspace, name: cleanName(name) },
				...(thing === undefined ? {} : { thing }),
				icon: await iconPictures(lookOf(icon, name), system),
			};
			if (where.kind === "computer") {
				const known = knowing === undefined ? {} : { knowing };
				return apps.plain.install({ ...app, machine: where.machine, ...known }, ctx);
			}
			return apps.plain.download({ ...app, system }, ctx);
		});
		setGoing(undefined);
		if (result.kind !== "done") {
			// Back to the computers, asked again: the one that failed may be gone.
			setAsks(undefined);
			setFailures((count) => count + 1);
			return;
		}
		const { value } = result;
		setAsks(value.kind === "asks" ? { where, asks: value } : undefined);
		if (value.kind !== "asks") setHanded({ where, handed: value });
	};
	const again = async (where: Where, app: AppId) => {
		const result = await action.run((ctx) => apps.plain.renew({ app }, ctx));
		if (result.kind === "done" && result.value.kind !== "asks") setHanded({ where, handed: result.value });
	};
	const appsHref = href(MeModalRoute, meRoute.format({ kind: "section", name: APPS_SECTION }));
	const count = apps.data.apps.rows.length;
	if (asks !== undefined) {
		return (
			<>
				<OthersAsk
					asks={asks.asks}
					key={asks.asks.users.key}
					onNo={() => setAsks(undefined)}
					onYes={() => void go(asks.where, asks.asks.users.key)}
					pending={action.pending}
				/>
				<ErrorLine text={action.error} />
			</>
		);
	}
	if (handed !== undefined) {
		return (
			<>
				<HandedOver
					again={() => void again(handed.where, handed.handed.app)}
					handed={handed.handed}
					key={handed.handed.kind === "windows" ? handed.handed.url : handed.handed.app}
					pending={action.pending}
					system={handed.where.system}
				/>
				<ErrorLine text={action.error} />
				<RowList>
					<ValueRow
						data={{ "data-desktop-apps-mine": "" }}
						href={appsHref}
						label={t("yourApps")}
						value={t("appCount", count)}
					/>
				</RowList>
				<div className={styles.foot}>
					<Button data-desktop-apps-another="" hierarchy="secondary" onClick={() => setHanded(undefined)}>
						{t("another")}
					</Button>
					<Button data-desktop-apps-done="" hierarchy="primary" onClick={close}>
						{t("done")}
					</Button>
				</div>
			</>
		);
	}
	const isNamed = cleanName(name) !== "";
	return (
		<>
			{what}
			<div className={styles.head}>
				<IconPreview Icon={iconOf(choice.kind as never)} choice={icon} name={name} onChoice={change} />
				<Field.Root className={styles.name}>
					<Field.Label>{t("name")}</Field.Label>
					<Input
						data-desktop-apps-name=""
						onChange={(event) => {
							// Counted as the launchers count: an emoji is one.
							const typed = [...event.target.value];
							setName(typed.length > NAME_MAX ? typed.slice(0, NAME_MAX).join("") : event.target.value);
						}}
						value={name}
					/>
				</Field.Root>
			</div>
			<IconControls choice={icon} onChoice={change} />
			<ErrorLine text={isNamed ? action.error : t("noName")} />
			<Places
				apps={apps}
				disabled={!isNamed || action.pending}
				failures={failures}
				go={(where) => void go(where)}
				going={going}
				target={choice.target}
				workspace={workspace}
			/>
			{count === 0 ? null : (
				<RowList>
					<ValueRow
						data={{ "data-desktop-apps-mine": "" }}
						href={appsHref}
						label={t("yourApps")}
						value={t("appCount", count)}
					/>
				</RowList>
			)}
		</>
	);
}

const SYSTEMS = { windows: "Windows", macos: "macOS" } as const;

/** What a computer that isn't connected, or a phone, gets. */
const LINES = { windows: "windowsLine", macos: "macLine", phone: "phoneCodeLine" } as const;
const NAMES = { windows: "windowsPc", macos: "mac", phone: "phone" } as const;

/** The computers to choose from: the connected ones, then any other. */
function Places({
	apps,
	workspace,
	disabled,
	failures,
	going,
	go,
	target,
}: {
	readonly apps: HeldApps;
	readonly target: AppTarget;
	readonly workspace: WorkspaceId;
	readonly disabled: boolean;
	/** How many installs failed here. */
	readonly failures: number;
	readonly going: Where | undefined;
	readonly go: (where: Where) => void;
}) {
	const { t } = useMessages(messages);
	const { computers, isLooking } = useComputers(apps, workspace, failures);
	const reaching = useAction(apps);
	const [others, setOthers] = useState<boolean>();
	const { reach } = apps.plain;
	const { overlap } = reaching;
	useEffect(() => {
		void overlap((ctx) => reach({}, ctx)).then((result) => {
			if (result.kind === "done") setOthers(result.value.others);
		});
	}, [overlap, reach]);
	const here = phoneHere();
	const isHere = here !== undefined;
	const isOld = useOldPiApp();
	return (
		<>
			{!isHere ? null : (
				<section className={styles.places}>
					<RowHeading>{t(here === "ios" ? "thisIphone" : "thisPhone")}</RowHeading>
					{others === false ? <RowNote>{t("othersCant")}</RowNote> : null}
					{isOld === true ? (
						<OldPiApp target={target} />
					) : (
						<RowList>
							<ChoiceRow
								Icon={PhoneIcon}
								data={{ "data-desktop-apps-here": here }}
								description={
									going?.kind === "download" && going.system === "phone"
										? t("preparing")
										: t(here === "ios" ? "thisIphoneLine" : "thisAndroidLine")
								}
								disabled={disabled || others !== true || isOld === undefined}
								name={t("homeScreen")}
								onChoose={() => go({ kind: "download", system: "phone" })}
							/>
						</RowList>
					)}
				</section>
			)}
			<section className={styles.places} data-desktop-apps-computers={isLooking ? "looking" : "ready"}>
				<RowHeading>{t("connected")}</RowHeading>
				{computers.length === 0 ? <RowNote>{t(isLooking ? "looking" : "noComputers")}</RowNote> : null}
				<RowList>
					{computers.map(({ machine, name, system, isOnline, users }) => {
						const isGoing = going?.kind === "computer" && going.machine === machine;
						const shared = users === "others" ? "othersUse" : users === "unknown" ? "othersMay" : undefined;
						const says = system === undefined ? "looking" : isOnline ? shared : "offline";
						return (
							<ChoiceRow
								Icon={ComputerIcon}
								data={{ "data-desktop-apps-computer": machine }}
								description={
									isGoing
										? t("installing", name)
										: [system && SYSTEMS[system], says && t(says)].filter(Boolean).join(" · ")
								}
								disabled={disabled || !isOnline}
								key={machine}
								name={name}
								onChoose={() => system && go({ kind: "computer", machine, name, system })}
							/>
						);
					})}
				</RowList>
				{computers.some(({ users }) => users === "agents") ? (
					<RowNote data={{ "data-desktop-apps-agents": "" }}>{t("agentsUse")}</RowNote>
				) : null}
			</section>
			<section className={styles.places}>
				<RowHeading>{t("otherComputer")}</RowHeading>
				{others === false && !isHere ? <RowNote>{t("othersCant")}</RowNote> : null}
				<RowList>
					{(!isHere ? (["windows", "macos", "phone"] as const) : (["windows", "macos"] as const)).map((system) => (
						<ChoiceRow
							Icon={system === "phone" ? PhoneIcon : ComputerIcon}
							data={{ "data-desktop-apps-download": system }}
							description={
								going?.kind === "download" && going.system === system ? t("preparing") : t(LINES[system])
							}
							disabled={disabled || others !== true}
							key={system}
							name={t(NAMES[system])}
							onChoose={() => go({ kind: "download", system })}
						/>
					))}
				</RowList>
			</section>
		</>
	);
}
