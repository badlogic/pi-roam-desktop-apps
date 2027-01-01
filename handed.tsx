// What became of an install or a new sign-in, in words: on a computer already, a file that downloads, or a command to
// type; what the system will warn of, and that a file or a command signs in as its person.

import { Button, ButtonLink, CodeSnippet, CopyButton, Heading } from "@earendil-works/elanor-react";
import { DownloadIcon, RowNote, TaskAltIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { useEffect, useRef } from "react";
import styles from "./install.module.css";
import { messages } from "./messages.ts";
import type { AppSystem, HandedApp, PhoneSystem } from "./own.ts";
import { addressHere, phoneHere } from "./this-phone.ts";

/** What was handed over (see the file's head); `again` asks for a download or a command once more. */
export function HandedOver({
	handed,
	system,
	again,
	pending,
}: {
	readonly handed: HandedApp;
	readonly system: AppSystem | PhoneSystem;
	readonly again: () => void;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => heading.current?.focus(), []);
	const url = handed.kind === "windows" ? handed.url : undefined;
	useEffect(() => {
		if (url !== undefined) save(url);
	}, [url]);
	const link = handed.kind === "phone" ? handed : undefined;
	const isHere = phoneHere() !== undefined;
	const { href, target } = link !== undefined && isHere ? addressHere(link.url) : {};
	useEffect(() => {
		// The press that asked for it is still what opens it.
		if (href === undefined) return;
		if (target === undefined) location.assign(href);
		else window.open(href, target, "noopener");
	}, [href, target]);
	const title = {
		installed: () => t("installedOn", handed.kind === "installed" ? handed.computer : ""),
		windows: () => t("downloaded"),
		macos: () => t("macCommand"),
		phone: () => t(isHere ? "phoneHere" : "phoneScan"),
	}[handed.kind]();
	return (
		<section className={styles.handed} data-desktop-apps-handed={handed.kind}>
			<Heading className={styles.handedTitle} level={3} ref={heading} size={6} tabIndex={-1}>
				{handed.kind === "installed" ? <TaskAltIcon /> : null}
				{title}
			</Heading>
			{handed.kind === "installed" ? (
				<RowNote>{t(system === "windows" ? "installedWindows" : "installedMac")}</RowNote>
			) : null}
			{handed.kind === "windows" ? (
				<>
					<RowNote>{t("downloadedLine")}</RowNote>
					<RowNote>{t("downloadedWarning")}</RowNote>
					<RowNote>{t("notPassedOn")}</RowNote>
					<Button
						className={styles.again}
						data-desktop-apps-again=""
						hierarchy="secondary"
						iconStart={<DownloadIcon />}
						onClick={again}
						pending={pending}
					>
						{t("downloadAgain")}
					</Button>
				</>
			) : null}
			{handed.kind === "macos" ? (
				<>
					<CodeSnippet data-desktop-apps-command="" variant="line">
						{handed.command}
					</CodeSnippet>
					<CopyButton
						className={styles.again}
						copiedLabel={t("copied")}
						data-desktop-apps-copy=""
						hierarchy="secondary"
						value={handed.command}
					>
						{t("copy")}
					</CopyButton>
					<RowNote>{t("macCommandLine")}</RowNote>
					<RowNote>{t("macNotPassedOn")}</RowNote>
					<Button
						className={styles.again}
						data-desktop-apps-again=""
						hierarchy="secondary"
						onClick={again}
						pending={pending}
					>
						{t("newCommand")}
					</Button>
				</>
			) : null}
			{link === undefined ? null : (
				<>
					{isHere ? (
						<RowNote>{t("phoneHereLine")}</RowNote>
					) : (
						<div className={styles.code} data-desktop-apps-code="">
							<QrCode label={t("phoneCode")} text={link.url} />
						</div>
					)}
					{href === undefined ? null : (
						<ButtonLink
							className={styles.again}
							data-desktop-apps-open=""
							hierarchy="secondary"
							href={href}
							rel="noopener"
							target={target}
						>
							{t("phoneOpen")}
						</ButtonLink>
					)}
					<CopyButton
						className={styles.again}
						copiedLabel={t("copied")}
						data-desktop-apps-copy=""
						hierarchy="secondary"
						value={link.url}
					>
						{t("copyLink")}
					</CopyButton>
					<RowNote>{t("phoneLine")}</RowNote>
					<Button
						className={styles.again}
						data-desktop-apps-again=""
						hierarchy="secondary"
						onClick={again}
						pending={pending}
					>
						{t("newLink")}
					</Button>
				</>
			)}
		</section>
	);
}

/** Saves the file at `url`: the page stays. */
function save(url: string): void {
	const link = document.createElement("a");
	link.href = url;
	link.download = "";
	link.click();
}
