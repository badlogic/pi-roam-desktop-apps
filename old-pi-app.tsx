// What the sheet says in a Pi app on Android from before Pi's move to `/pwa/` (`isOldPiApp`), where it would offer the
// home screen: nothing can be installed beside that app, and no link leads out of its window. So it says the whole way in
// the order of what is on the screen, and gives the address to take along.

import { CopyButton } from "@earendil-works/elanor-react";
import { RowNote, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { AppTarget } from "./contract.ts";
import styles from "./install.module.css";
import { messages } from "./messages.ts";
import { hasMoved, isOldPiApp } from "./this-phone.ts";

/** Whether the page is in such an app's window; `undefined` until it is known. */
export function useOldPiApp(): boolean | undefined {
	const [isOld, setIsOld] = useState<boolean>();
	useEffect(() => void isOldPiApp().then(setIsOld), []);
	return isOld;
}

/** The way to an app of `target` from there (see the file's head). */
export function OldPiApp({ target }: { readonly target: AppTarget }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [moved, setMoved] = useState<boolean>();
	useEffect(() => void hasMoved().then(setMoved), []);
	// Another Pi app covers the phone again where the Pi itself hasn't moved: this one goes first there.
	const last = moved === false ? [t("oldPiInstallFirst"), t("oldPiPiAfter")] : [t("oldPiAddPi"), t("oldPiInstall")];
	const { workspace, thing } = target;
	const shown =
		thing === undefined ? { kind: "workspace" as const, workspace } : { kind: "thing" as const, workspace, thing };
	// Its own page: the search the steps name is for what is open.
	const url = new URL(links.href(shown), location.origin).href;
	return (
		<div
			className={styles.oldPi}
			data-desktop-apps-old-pi={moved === undefined ? "looking" : moved ? "moved" : "stays"}
		>
			<strong>{t("oldPiTitle")}</strong>
			<RowNote>{t("oldPiText")}</RowNote>
			{moved === undefined ? null : (
				<ol className={styles.steps}>
					{[t("oldPiCopy"), t("oldPiRemove"), t("oldPiPaste"), ...last].map((step) => (
						<li key={step}>{step}</li>
					))}
				</ol>
			)}
			<CopyButton copiedLabel={t("copied")} data-desktop-apps-copy="" hierarchy="primary" value={url}>
				{t("copyLink")}
			</CopyButton>
		</div>
	);
}
