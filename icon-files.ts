// An icon as Windows and macOS keep it, made of its PNGs. Pure.

import type { IconPictures } from "./png.ts";

/** Windows' icon file: every size up to 256, which is the largest it holds. */
export function icoFile(pictures: IconPictures): Uint8Array {
	const images = [...pictures].filter(([size]) => size <= 256);
	const head = Buffer.alloc(6 + 16 * images.length);
	head.writeUInt16LE(1, 2);
	head.writeUInt16LE(images.length, 4);
	let offset = head.length;
	images.forEach(([size, png], at) => {
		const entry = 6 + 16 * at;
		// 256 is written as 0.
		head.writeUInt8(size % 256, entry);
		head.writeUInt8(size % 256, entry + 1);
		head.writeUInt16LE(1, entry + 4);
		head.writeUInt16LE(32, entry + 6);
		head.writeUInt32LE(png.length, entry + 8);
		head.writeUInt32LE(offset, entry + 12);
		offset += png.length;
	});
	return Buffer.concat([head, ...images.map(([, png]) => png)]);
}

/**
 * macOS' names of the sizes, each for a picture of the size beside it. The 16 and 32 pixel names without "at 2x" (icp4,
 * icp5) are left out: macOS shows PNGs under them damaged in an app's icon, and draws them from the next size instead.
 */
const MAC_TYPES = [
	["ic11", 32],
	["ic07", 128],
	["ic13", 256],
	["ic08", 256],
	["ic14", 512],
	["ic09", 512],
] as const;

/** macOS' icon file. */
export function icnsFile(pictures: IconPictures): Uint8Array {
	const parts = MAC_TYPES.map(([type, size]) => part(type, pictures.get(size)!));
	return part("icns", Buffer.concat(parts));
}

function part(type: string, body: Uint8Array): Buffer {
	const head = Buffer.alloc(8);
	head.write(type, "latin1");
	head.writeUInt32BE(8 + body.length, 4);
	return Buffer.concat([head, body]);
}
