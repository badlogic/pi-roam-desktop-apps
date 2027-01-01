// The page an installed app opens: its target alone, its own view by the order every tab follows, else its Settings.
// Nothing of Pi is around it, so what leads elsewhere stays in this window (`window-guard.tsx`), with a line on top that
// leads back to what the app is about.

import type { PathRow } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ChevronLeftIcon,
	type Destination,
	HostedView,
	type RouteShape,
	redirect,
	Settings,
	type Target,
	useLinks,
	useLocate,
	useMessages,
	usePageSlot,
	useScreenId,
	ViewHostProvider,
} from "@earendil-works/pi-roam/v1/web";
import { targetKey, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect, useMemo, useState } from "react";
import { SETTINGS_PIECE, WindowApp, windowPath } from "./contract.ts";
import { messages } from "./messages.ts";
import { tellSizes } from "./widget-size.ts";
import styles from "./window.module.css";
import { appTargetOf, WindowHome } from "./window-home.ts";

/** What the window shows of its target: its view, or its Settings. */
export type WindowRoute = { readonly kind: "view" } | { readonly kind: "settings" };

export const VIEW: WindowRoute = { kind: "view" };
export const SETTINGS: WindowRoute = { kind: "settings" };

export const windowRoute: RouteShape<WindowRoute> = {
	parse: (segments) => {
		if (segments[0] !== SETTINGS_PIECE) return { value: VIEW, inner: segments };
		return segments.length === 1 ? { value: SETTINGS, inner: [] } : undefined;
	},
	format: ({ kind }) => (kind === "settings" ? [SETTINGS_PIECE] : []),
};

/** What the window showed last, on which screen of the page's history. */
type Last = { readonly screen: string; readonly focus: Target | null; readonly path: readonly PathRow[] };

/** The window (see the file's head). */
export function WindowView({ focus, path, route }: AppProps<WindowRoute>) {
	const screen = useScreenId();
	const address = useRoute();
	const [last, setLast] = useState<Last>({ screen, focus, path });
	// Pi leads a page whose target went to the place above it, on the same screen. An app is about its target alone: it
	// says that it is gone instead.
	const wentUp = last.screen === screen && last.focus !== null && isAbove(focus, last);
	// A step to another page has its screen a moment before its target: what still shows is not that screen's.
	const isThere = focus !== null && "target" in address && targetKey(address.target) === targetKey(focus);
	if (!wentUp && isThere && (last.screen !== screen || last.focus !== focus || last.path !== path))
		setLast({ screen, focus, path });
	useLayoutEffect(() => {
		if (wentUp && last.focus !== null) redirect(windowPath(appTargetOf(last.focus)));
	}, [wentUp, last]);
	const links = useLinks();
	const host = useMemo(
		() => ({
			open: (target: Target, to?: Destination) => {
				const isSettings = to?.kind === "settings";
				links.open(target, {
					kind: "app",
					app: WindowApp,
					piece: windowRoute.format(isSettings ? SETTINGS : VIEW),
				});
			},
		}),
		[links],
	);
	if (focus === null || wentUp) return null;
	return (
		<div className={styles.window} data-desktop-apps-window={focus.kind} ref={tellSizes}>
			<Name focus={focus} path={path} />
			<ViewHostProvider value={host}>
				<div className={styles.view}>
					{route.value.kind === "settings" && (focus.kind === "workspace" || focus.kind === "thing") ? (
						<Settings key={targetKey(focus)} target={focus} />
					) : (
						<HostedView
							onPiece={(piece, how) => (how === "push" ? route.go : route.replace)(VIEW, piece)}
							piece={route.inner}
							target={focus}
						/>
					)}
				</div>
			</ViewHostProvider>
		</div>
	);
}

/** Whether `focus` is a place above what showed last. */
function isAbove(focus: Target | null, { focus: before, path }: Last): boolean {
	if (focus?.kind !== "workspace" || before === null || targetKey(focus) === targetKey(before)) return false;
	return path.some(({ workspace }) => workspace === focus.workspace);
}

/** Names the window after what it shows, and leads back to what the app is about once it shows something else. */
function Name({ focus, path }: { readonly focus: Target; readonly path: readonly PathRow[] }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const located = useLocate(focus);
	const own = located.kind === "ready" && "name" in located.row ? located.row.name : undefined;
	const name = focus.kind === "workspace" ? path.at(-1)?.name : own;
	const [home, setHome] = usePageSlot(WindowHome);
	useLayoutEffect(() => {
		if (name === undefined) return;
		const before = document.title;
		document.title = name;
		return () => {
			document.title = before;
		};
	}, [name]);
	useLayoutEffect(() => {
		if (name !== undefined) setHome((home) => home ?? { target: focus, name });
	}, [name, focus, setHome]);
	if (home === null || targetKey(home.target) === targetKey(focus)) return null;
	return (
		<a
			className={styles.back}
			data-desktop-apps-back=""
			href={links.href(home.target, { kind: "app", app: WindowApp })}
		>
			<ChevronLeftIcon />
			<span>{t("backTo", home.name)}</span>
		</a>
	);
}
