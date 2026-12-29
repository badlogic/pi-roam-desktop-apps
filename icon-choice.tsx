// How an app's icon is chosen: the kind's symbol, the name's first letter, an emoji or a picture, and the colour behind.

import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import { ErrorLine, ImageIcon, InputRow, RowList, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useLayoutEffect, useMemo, useRef, useState } from "react";
import { COLOURS, type Drawing, drawIcon, type Look, letterOf, symbolOf } from "./icon-draw.ts";
import styles from "./install.module.css";
import { messages } from "./messages.ts";

/** What was chosen, kept while another way is looked at. */
export type IconChoice = {
	readonly kind: Look["kind"];
	readonly colour: string;
	readonly emoji: string;
	readonly picture: ImageBitmap | undefined;
	readonly symbol: Drawing | undefined;
};

export const FIRST_CHOICE: IconChoice = {
	kind: "symbol",
	colour: COLOURS[0],
	emoji: "🚀",
	picture: undefined,
	symbol: undefined,
};

/** What `choice` draws for an app named `name`. */
export function lookOf({ kind, colour, emoji, picture, symbol }: IconChoice, name: string): Look {
	switch (kind) {
		case "symbol":
			// A kind whose icon is no plain drawing gets its app's letter.
			return symbol === undefined ? { kind: "letter", letter: letterOf(name), colour } : { kind, symbol, colour };
		case "letter":
			return { kind, letter: letterOf(name), colour };
		case "emoji":
			return { kind, emoji, colour };
		case "picture":
			return { kind, picture, colour };
	}
}

/** The icon as it will look; `Icon`, the target's own, is drawn unseen beside it for its shapes. */
export function IconPreview({
	choice,
	onChoice,
	name,
	Icon,
}: {
	readonly choice: IconChoice;
	readonly onChoice: (change: (before: IconChoice) => IconChoice) => void;
	readonly name: string;
	readonly Icon: ComponentType;
}) {
	const { t } = useMessages(messages);
	const canvas = useRef<HTMLCanvasElement>(null);
	const own = useRef<HTMLSpanElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another icon is another drawing.
	useLayoutEffect(() => {
		const symbol = symbolOf(own.current?.querySelector("svg"));
		onChoice((before) => ({ ...before, symbol }));
	}, [Icon, onChoice]);
	const look = useMemo(() => lookOf(choice, name), [choice, name]);
	useLayoutEffect(() => {
		if (canvas.current !== null) drawIcon(canvas.current, look, "windows");
	}, [look]);
	return (
		<>
			<canvas
				aria-label={t("iconPreview")}
				className={styles.preview}
				height={192}
				ref={canvas}
				role="img"
				width={192}
			/>
			<span aria-hidden="true" className={styles.unseen} ref={own}>
				<Icon />
			</span>
		</>
	);
}

const KINDS = ["symbol", "letter", "emoji", "picture"] as const;
const KIND_WORD = {
	symbol: "iconSymbol",
	letter: "iconLetter",
	emoji: "iconEmoji",
	picture: "iconPicture",
} as const;

/** The ways to choose, and what the chosen one needs. */
export function IconControls({
	choice,
	onChoice,
}: {
	readonly choice: IconChoice;
	readonly onChoice: (change: (before: IconChoice) => IconChoice) => void;
}) {
	const { t } = useMessages(messages);
	const file = useRef<HTMLInputElement>(null);
	const [isBad, setBad] = useState(false);
	const pick = async (chosen: File | undefined) => {
		if (chosen === undefined) return;
		// What the browser can't read is no picture for an icon either.
		const picture = await createImageBitmap(chosen).catch(() => undefined);
		setBad(picture === undefined);
		if (picture !== undefined) onChoice((before) => ({ ...before, kind: "picture", picture }));
	};
	return (
		<div className={styles.controls}>
			<SegmentedControl.Root
				aria-label={t("icon")}
				onValueChange={([kind]) => {
					if (kind !== undefined) onChoice((before) => ({ ...before, kind: kind as IconChoice["kind"] }));
				}}
				value={[choice.kind]}
			>
				{KINDS.map((kind) => (
					<SegmentedControl.Item data-desktop-apps-icon={kind} key={kind} value={kind}>
						{t(KIND_WORD[kind])}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			{choice.kind === "emoji" ? (
				<RowList>
					<InputRow
						data={{ "data-desktop-apps-emoji": "" }}
						label={t("emoji")}
						onChange={(text) => {
							const typed = [...new Intl.Segmenter().segment(text.trim())].map(({ segment }) => segment);
							// Another one typed beside it, before or after, takes its place.
							onChoice((before) => ({
								...before,
								emoji: typed.find((each) => each !== before.emoji) ?? typed[0] ?? "",
							}));
						}}
						value={choice.emoji}
					/>
				</RowList>
			) : null}
			{choice.kind === "picture" ? (
				<>
					<Button hierarchy="secondary" iconStart={<ImageIcon />} onClick={() => file.current?.click()}>
						{t("choosePicture")}
					</Button>
					<input
						accept="image/*"
						data-desktop-apps-picture=""
						hidden
						onChange={(event) => {
							void pick(event.target.files?.[0]);
							event.target.value = "";
						}}
						ref={file}
						type="file"
					/>
					<ErrorLine text={isBad ? t("badPicture") : undefined} />
				</>
			) : (
				<fieldset aria-label={t("icon")} className={styles.colours}>
					{COLOURS.map((colour, at) => (
						<label
							className={styles.colour}
							key={colour}
							style={{ "--colour": `var(--primitive-color-${colour})` } as object}
						>
							<input
								aria-label={t("iconColour", at + 1)}
								checked={choice.colour === colour}
								name="desktop-apps-colour"
								onChange={() => onChoice((before) => ({ ...before, colour }))}
								type="radio"
							/>
						</label>
					))}
				</fieldset>
			)}
		</div>
	);
}
