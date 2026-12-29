// What the plugin's server does with this folder's files (README.md, "What the server puts where"), for the tests.
import { readFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const here = (name) => new URL(`../${name}`, import.meta.url);

const xml = (text) =>
	text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

export function infoPlist(id, name) {
	return readFileSync(here("Info.plist.template"), "utf8").replace(/\{\{(id|name)\}\}/g, (_, key) => xml({ id, name }[key]));
}

/** The one-liner's script; `files` as Buffers by name, `start` an empty one for none; `wrap` breaks its lines at 76. */
export function downloadScript(files, wrap = false) {
	return readFileSync(here("download.sh.template"), "utf8").replace(/^\{\{(.+)\}\}$/gm, (_, name) => {
		if (!files[name]) throw new Error(`no ${name}`);
		const text = files[name].toString("base64");
		return wrap ? text.replace(/.{76}(?=.)/g, "$&\n") : text;
	});
}

/** A 256 pixel icon of one color, as an icns. */
export function icon([r, g, b] = [90, 60, 220]) {
	const size = 256;
	const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(size).fill(Buffer.from([r, g, b, 255])))]);
	const chunk = (type, data) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc32(body), body.length + 4);
		return out;
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(size, 0);
	head.writeUInt32BE(size, 4);
	head.set([8, 6, 0, 0, 0], 8);
	const png = Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(Buffer.concat(Array(size).fill(row)))),
		chunk("IEND", Buffer.alloc(0)),
	]);
	const out = Buffer.alloc(16);
	out.write("icns", 0);
	out.writeUInt32BE(png.length + 16, 4);
	out.write("ic08", 8);
	out.writeUInt32BE(png.length + 8, 12);
	return Buffer.concat([out, png]);
}
