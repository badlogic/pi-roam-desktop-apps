// The icon's pictures as the page sends them, checked on the server before anything keeps them: PNGs of one exact size,
// whole and nothing else in them. What a launcher or a system reads later is what was checked here.

import { crc32, inflateSync } from "node:zlib";

/** An icon's sizes, the order it is sent and kept in. */
export const ICON_SIZES = [16, 32, 48, 128, 256, 512] as const;

/** The most bytes of an icon's pictures together: a page's connection takes one message of 1 MiB. */
export const ICON_MAX = 900_000;

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Why a picture is refused. */
export class BadPicture extends Error {}

/**
 * `bytes` as a PNG `size` pixels wide and high, 8 bits a channel, with or without transparency; only the parts that draw
 * it are kept (no texts, no profiles). Throws `BadPicture` for anything else.
 */
export function checkedPng(bytes: Uint8Array, size: number): Uint8Array {
	const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (png.length > ICON_MAX) throw new BadPicture("it is too large");
	if (!png.subarray(0, 8).equals(SIGNATURE)) throw new BadPicture("it is no PNG");
	const kept: Buffer[] = [SIGNATURE];
	const data: Buffer[] = [];
	let channels = 0;
	let at = 8;
	for (let ended = false; !ended; ) {
		if (at + 12 > png.length) throw new BadPicture("it is cut off");
		const length = png.readUInt32BE(at);
		const end = at + 12 + length;
		if (end > png.length) throw new BadPicture("it is cut off");
		const type = png.toString("latin1", at + 4, at + 8);
		if (crc32(png.subarray(at + 4, end - 4)) !== png.readUInt32BE(end - 4)) throw new BadPicture("it is damaged");
		const body = png.subarray(at + 8, end - 4);
		if ((channels === 0) !== (type === "IHDR")) throw new BadPicture("it is damaged");
		if (type === "IHDR") channels = channelsOf(body, size);
		if (type === "IDAT") data.push(body);
		if (type === "IHDR" || type === "IDAT" || type === "IEND") kept.push(png.subarray(at, end));
		else if (/^[A-Z]/.test(type)) throw new BadPicture("it needs a part nobody knows");
		ended = type === "IEND";
		at = end;
	}
	if (at !== png.length) throw new BadPicture("something follows it");
	const raw = size * (1 + size * channels);
	let drawn: Buffer;
	try {
		// Bounded: a few bytes can unfold to gigabytes.
		drawn = inflateSync(Buffer.concat(data), { maxOutputLength: raw });
	} catch {
		throw new BadPicture("its pixels are damaged");
	}
	if (drawn.length !== raw) throw new BadPicture("pixels are missing");
	return Buffer.concat(kept);
}

/** The bytes of a pixel, by the header `body` of a picture that has to be `size` pixels wide and high. */
function channelsOf(body: Buffer, size: number): number {
	if (body.length !== 13) throw new BadPicture("it is damaged");
	if (body.readUInt32BE(0) !== size || body.readUInt32BE(4) !== size) throw new BadPicture(`it is not ${size} pixels`);
	const [depth, color, compression, filter, interlace] = body.subarray(8);
	if (depth !== 8 || (color !== 2 && color !== 6))
		throw new BadPicture("its colours are kept in a way icons don't use");
	if (compression !== 0 || filter !== 0 || interlace !== 0)
		throw new BadPicture("it is kept in a way icons don't use");
	return color === 6 ? 4 : 3;
}

/** An icon's pictures by size, checked. */
export type IconPictures = ReadonlyMap<number, Uint8Array>;

/** The pictures of an icon, one per size in order, each checked. */
export function checkedIcon(pictures: readonly Uint8Array[]): IconPictures {
	if (pictures.length !== ICON_SIZES.length) throw new BadPicture("a size is missing");
	if (pictures.reduce((sum, { length }) => sum + length, 0) > ICON_MAX) throw new BadPicture("it is too large");
	return new Map(ICON_SIZES.map((size, at) => [size, checkedPng(pictures[at]!, size)] as const));
}
