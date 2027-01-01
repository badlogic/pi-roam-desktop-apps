// What keeps a page that is an app's window one, on every page and outside every view: a link or a move to another app of
// Pi, or home, stays in the window; and what can't be shown there says so in the window's own way, where Pi would show
// its bar around "Not available".

import { ButtonLink, EmptyState } from "@earendil-works/elanor-react";
import { redirect, useLinks, useMessages, usePageSlot, usePageView } from "@earendil-works/pi-roam/v1/web";
import { targetKey, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect } from "react";
import { WindowApp, windowPath } from "./contract.ts";
import { messages } from "./messages.ts";
import { phoneHere } from "./this-phone.ts";
import styles from "./window.module.css";
import { appTargetOf, WindowHome } from "./window-home.ts";

/** The guard (see the file's head). */
export function WindowGuard() {
	const route = useRoute();
	const [home] = usePageSlot(WindowHome);
	const face = "face" in route ? route.face : undefined;
	const isWindow = face?.kind === "app" && face.app === WindowApp;
	const target = "target" in route ? route.target : undefined;
	const leaves = home !== null && !isWindow && route.kind !== "unknown";
	const stay = leaves
		? windowPath(appTargetOf(target ?? home.target), face?.kind === "settings" ? "settings" : "view")
		: undefined;
	useLayoutEffect(() => {
		if (stay !== undefined) redirect(stay);
	}, [stay]);
	if (!isWindow && home === null) return null;
	const isElsewhere = home !== null && (target === undefined || targetKey(target) !== targetKey(home.target));
	return <Cover isElsewhere={isElsewhere} />;
}

/** Covers the page while the window can't show its target, with a way back where it `isElsewhere`. */
function Cover({ isElsewhere }: { readonly isElsewhere: boolean }) {
	const { t } = useMessages(messages);
	const page = usePageView();
	const links = useLinks();
	const [home] = usePageSlot(WindowHome);
	const isGone = page.kind === "unavailable" || page.kind === "unknown";
	if (!isGone && page.kind !== "failed") return null;
	return (
		<div className={styles.cover} data-desktop-apps-cover={page.kind} role="alert">
			<EmptyState.Root>
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={1}>{t(isGone ? "goneTitle" : "failedTitle")}</EmptyState.Title>
						<EmptyState.Description>{page.kind === "failed" ? page.error : t("goneText")}</EmptyState.Description>
						{isGone && !isElsewhere ? (
							<EmptyState.Description>
								{t(phoneHere() === undefined ? "goneRemove" : "goneRemovePhone")}
							</EmptyState.Description>
						) : null}
					</EmptyState.Copy>
					{isElsewhere && home !== null ? (
						<EmptyState.Actions>
							<ButtonLink hierarchy="secondary" href={links.href(home.target, { kind: "app", app: WindowApp })}>
								{t("backTo", home.name)}
							</ButtonLink>
						</EmptyState.Actions>
					) : null}
				</EmptyState.Body>
			</EmptyState.Root>
		</div>
	);
}
