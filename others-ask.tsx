// The question before an app goes to a computer whose files others open: with them they could be its person.

import { Button, Heading } from "@earendil-works/elanor-react";
import { RowNote, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import styles from "./install.module.css";
import { messages } from "./messages.ts";
import type { Handed } from "./own.ts";

/** What the server asks before an install. */
export type Asks = Extract<Handed, { readonly kind: "asks" }>;

/** Names who else gets at the computer, and asks for a second yes. */
export function OthersAsk({
	asks: { computer, users },
	onYes,
	onNo,
	pending,
}: {
	readonly asks: Asks;
	readonly onYes: () => void;
	readonly onNo: () => void;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => heading.current?.focus(), []);
	return (
		<section className={styles.handed} data-desktop-apps-others={users.who}>
			<Heading className={styles.handedTitle} level={3} ref={heading} size={6} tabIndex={-1}>
				{t(users.who === "unknown" ? "unknownTitle" : "othersTitle", computer)}
			</Heading>
			<RowNote>
				{users.who === "unknown"
					? t("unknownWho", computer)
					: t("othersWho", computer, users.names.join(", "), users.more)}
			</RowNote>
			<div className={styles.foot}>
				<Button data-desktop-apps-no="" hierarchy="secondary" onClick={onNo}>
					{t("cancel")}
				</Button>
				<Button data-desktop-apps-yes="" hierarchy="primary" onClick={onYes} pending={pending}>
					{t("installAnyway")}
				</Button>
			</div>
		</section>
	);
}
