// An app's icon, drawn on the page: a sign on a colour, or a picture. Every size is drawn for itself, so a sign is sharp
// at 16 pixels too.

import { ICON_MAX, ICON_SIZES } from "./icon-sizes.ts";
import type { AppSystem } from "./own.ts";

/** What an icon is drawn for. */
export type IconFor = AppSystem | "phone";

/** A kind's symbol as its icon has it: the shapes, and the box they are drawn in. */
export type Drawing = { readonly shapes: readonly string[]; readonly box: readonly [number, number, number, number] };

/** What an icon shows. */
export type Look =
	| { readonly kind: "symbol"; readonly symbol: Drawing | undefined; readonly colour: string }
	| { readonly kind: "letter"; readonly letter: string; readonly colour: string }
	| { readonly kind: "emoji"; readonly emoji: string; readonly colour: string }
	| { readonly kind: "picture"; readonly picture: ImageBitmap | undefined; readonly colour: string };

/** The brand's colours to choose from, by their token. */
export const COLOURS = [
	"cerulian-blue-600",
	"turquoise-green-600",
	"amethyst-violet-560",
	"coral-red-560",
	"cream-yellow-600",
	"graphite-700",
] as const;

/** A colour's value now: a canvas knows no token. */
export function colourOf(colour: string): string {
	return getComputedStyle(document.documentElement).getPropertyValue(`--primitive-color-${colour}`).trim();
}

/** The first letter or sign of `name`, whole: an emoji of several code points, a letter with its accents. */
export function letterOf(name: string): string {
	const [first] = new Intl.Segmenter().segment(name.trim());
	return (first?.segment ?? "?").toLocaleUpperCase();
}

/**
 * Draws `look` on `canvas`, as large as it is. A Mac's icons stand in a margin, Windows' fill their square. A phone cuts
 * its own shape out of a whole square, on Android down to a circle of four fifths: the sign stays inside that.
 */
export function drawIcon(canvas: HTMLCanvasElement, look: Look, system: IconFor): void {
	const size = canvas.width;
	const pen = canvas.getContext("2d")!;
	pen.clearRect(0, 0, size, size);
	// Apple's grid: 100 of 1024 on each side. Below 32 pixels every pixel counts.
	const margin = system === "macos" && size > 32 ? Math.round((size * 100) / 1024) : 0;
	const side = size - 2 * margin;
	pen.save();
	pen.beginPath();
	pen.roundRect(margin, margin, side, side, system === "phone" ? 0 : side * 0.22);
	pen.clip();
	pen.fillStyle = colourOf(look.colour);
	pen.fillRect(margin, margin, side, side);
	pen.fillStyle = colourOf("white");
	pen.translate(margin, margin);
	if (system === "phone" && look.kind !== "picture") {
		pen.translate(side * 0.1, side * 0.1);
		pen.scale(0.8, 0.8);
	}
	if (look.kind === "picture") drawPicture(pen, look.picture, side);
	else if (look.kind === "symbol") drawSymbol(pen, look.symbol, side);
	else if (look.kind === "letter") drawText(pen, look.letter, side, 0.6);
	else drawText(pen, look.emoji, side, 0.68);
	pen.restore();
}

function drawPicture(pen: CanvasRenderingContext2D, picture: ImageBitmap | undefined, side: number): void {
	if (picture === undefined) return;
	const scale = side / Math.min(picture.width, picture.height);
	const [width, height] = [picture.width * scale, picture.height * scale];
	pen.imageSmoothingQuality = "high";
	pen.drawImage(picture, (side - width) / 2, (side - height) / 2, width, height);
}

function drawSymbol(pen: CanvasRenderingContext2D, symbol: Drawing | undefined, side: number): void {
	if (symbol === undefined) return;
	const [x, y, width, height] = symbol.box;
	const wide = side * 0.62;
	pen.translate((side - wide) / 2, (side - wide) / 2);
	pen.scale(wide / width, wide / height);
	pen.translate(-x, -y);
	for (const shape of symbol.shapes) pen.fill(new Path2D(shape));
}

function drawText(pen: CanvasRenderingContext2D, text: string, side: number, share: number): void {
	const fonts = getComputedStyle(document.body).fontFamily;
	pen.font = `600 ${side * share}px ${fonts}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
	pen.textAlign = "center";
	const { actualBoundingBoxAscent: above, actualBoundingBoxDescent: below, width } = pen.measureText(text);
	const fit = Math.min(1, (side * 0.86) / Math.max(1, width));
	pen.translate(side / 2, side / 2 + ((above - below) / 2) * fit);
	pen.scale(fit, fit);
	pen.fillText(text, 0, 0);
}

/** The icon's pictures as the server takes them: PNGs, one per size, small enough to be sent together. */
export async function iconPictures(look: Look, system: IconFor): Promise<Uint8Array[]> {
	// Fewer shades until it fits: only a picture full of noise needs any of it.
	for (let bits = 0; ; bits++) {
		const pictures = await Promise.all(ICON_SIZES.map((size) => pictureAt(size, look, system, bits)));
		if (bits === 6 || pictures.reduce((sum, { length }) => sum + length, 0) <= ICON_MAX) return pictures;
	}
}

async function pictureAt(size: number, look: Look, system: IconFor, bits: number): Promise<Uint8Array> {
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	drawIcon(canvas, look, system);
	if (bits > 0) {
		const pen = canvas.getContext("2d")!;
		const pixels = pen.getImageData(0, 0, size, size);
		const { data } = pixels;
		for (let at = 0; at < data.length; at++) data[at] = (data[at]! >> bits) << bits;
		pen.putImageData(pixels, 0, 0);
	}
	const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
	return new Uint8Array(await blob!.arrayBuffer());
}

/** The shapes of the icon `svg` draws; none for one that is no plain filled drawing. */
export function symbolOf(svg: SVGSVGElement | null | undefined): Drawing | undefined {
	const { x = 0, y = 0, width = 0, height = 0 } = svg?.viewBox.baseVal ?? {};
	const shapes = [...(svg?.querySelectorAll("path") ?? [])].map((path) => path.getAttribute("d") ?? "");
	return shapes.length > 0 && width > 0 && height > 0 ? { shapes, box: [x, y, width, height] } : undefined;
}
