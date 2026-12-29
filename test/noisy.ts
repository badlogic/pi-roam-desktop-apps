// An icon nearly as large as one may be: noise, which no compression makes smaller, in 32 steps a colour.

import { randomBytes } from "node:crypto";
import { deflateSync } from "node:zlib";
import { ICON_SIZES } from "../icon-sizes.ts";
import { chunk, png } from "./world.ts";

/** The icon, opaque as a photograph is. */
export function noisy(): Buffer[] {
	return ICON_SIZES.map((size) => {
		const rows = Array.from({ length: size }, () => {
			const row = randomBytes(1 + 4 * size);
			for (let at = 0; at < row.length; at++) row[at]! &= 0xf8;
			row[0] = 0;
			for (let at = 4; at < row.length; at += 4) row[at] = 255;
			return row;
		});
		return Buffer.concat([
			png(size).subarray(0, 33),
			chunk("IDAT", deflateSync(Buffer.concat(rows))),
			chunk("IEND", Buffer.alloc(0)),
		]);
	});
}
