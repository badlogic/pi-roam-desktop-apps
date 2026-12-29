// Draws pi-app.ico, the launcher's own icon: Pi's mark, as in Pi Roam's favicon.svg. Run: node icon.mjs
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
const pink = [228, 138, 122], blue = [79, 142, 179], yellow = [234, 182, 93], dark = [22, 21, 20];
const cells = [[0, 0, 3, 1, pink], [2, 1, 1, 1, pink], [0, 1, 1, 3, blue], [1, 2, 1, 1, blue], [3, 2, 1, 2, yellow]];
function pixels(size) {
	const cell = Math.max(1, Math.round((size * 0.68) / 4)), edge = Math.floor((size - 4 * cell) / 2), out = Buffer.alloc(size * size * 4);
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const cx = Math.floor((x - edge) / cell), cy = Math.floor((y - edge) / cell);
			const hit = cells.find(([l, t, w, h]) => cx >= l && cx < l + w && cy >= t && cy < t + h);
			out.set([...(hit?.[4] ?? dark), 255], (y * size + x) * 4);
		}
	return out;
}
const chunk = (type, data) => {
	const body = Buffer.concat([Buffer.from(type), data]), length = Buffer.alloc(4), crc = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, crc]);
};
function png(size) {
	const from = pixels(size), rows = Buffer.alloc(size * (size * 4 + 1)), head = Buffer.alloc(13);
	for (let y = 0; y < size; y++) from.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
	head.writeUInt32BE(size, 0);
	head.writeUInt32BE(size, 4);
	head.set([8, 6, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
function bitmap(size) {
	const from = pixels(size), head = Buffer.alloc(40), body = Buffer.alloc(size * size * 4), mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
	head.writeUInt32LE(40, 0);
	head.writeInt32LE(size, 4);
	head.writeInt32LE(size * 2, 8);
	head.writeUInt16LE(1, 12);
	head.writeUInt16LE(32, 14);
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const s = (y * size + x) * 4, d = ((size - 1 - y) * size + x) * 4;
			body.set([from[s + 2], from[s + 1], from[s], 255], d);
		}
	return Buffer.concat([head, body, mask]);
}
const sizes = [16, 20, 24, 32, 48, 256], images = sizes.map((s) => (s === 256 ? png(s) : bitmap(s)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((s, i) => {
	const o = 6 + 16 * i;
	head[o] = head[o + 1] = s & 255;
	head.writeUInt16LE(1, o + 4);
	head.writeUInt16LE(32, o + 6);
	head.writeUInt32LE(images[i].length, o + 8);
	head.writeUInt32LE(at, o + 12);
	at += images[i].length;
});
writeFileSync(new URL("pi-app.ico", import.meta.url), Buffer.concat([head, ...images]));
