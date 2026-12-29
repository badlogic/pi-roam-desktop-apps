// The files an app is made of, pure: names, pictures, icons, app.json, the Windows download, the Mac's files. What the
// launchers check (docs/design.md) is what is built here.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import "@earendil-works/pi-roam/v1";
import { appOrigin, hostOrigin } from "../address.ts";
import { APP_ID, type AppId, appJson, newAppId, windowsDownload } from "../app-file.ts";
import { cleanName, exeName } from "../app-name.ts";
import { answerOf } from "../computers.ts";
import { icnsFile, icoFile } from "../icon-files.ts";
import { ICON_SIZES } from "../icon-sizes.ts";
import { downloadScript, infoPlist } from "../mac-files.ts";
import { checkedIcon, checkedPng } from "../png.ts";
import { appKey } from "../sign-in.ts";
import { chunk, ICON, png } from "./world.ts";

const ID = "k3v9x2m4q8" as AppId;
const URL_ = "https://pi.example.test/at/w/a/t/b?app=badlogic.desktop-apps.window";

describe("an app's name", () => {
	it("keeps what people write", () => {
		for (const name of [
			"Budget",
			"Müller & Söhne",
			'Ann\'s "best" list',
			"家計簿",
			"👨‍👩‍👧‍👦 Family",
			"a/b: c?",
			"CON",
			"ends.",
		])
			assert.equal(cleanName(name), name);
	});

	it("loses control characters, line breaks, direction overrides and spaces at its ends", () => {
		assert.equal(cleanName("  a\u0000b\r\nc\u2028d\t e \u202egnp.exe\u202c\u2066x\u2069 "), "a b c d e gnp.exe x");
		assert.equal(cleanName(" \u202e \n"), "");
		assert.equal(cleanName("a\ud800"), "a\ufffd", "half a character");
	});

	it("is 80 code points at most, never cut inside one and never ending in a space", () => {
		assert.equal(cleanName("x".repeat(80)), "x".repeat(80));
		assert.equal(cleanName("x".repeat(81)), "x".repeat(80));
		assert.equal(cleanName("🦊".repeat(80)), "🦊".repeat(80), "160 UTF-16 units");
		assert.equal([...cleanName("🦊".repeat(90))].length, 80);
		assert.equal(cleanName(`${"x".repeat(79)} yz`), "x".repeat(79));
	});

	it("becomes a file name Windows takes", () => {
		const names = {
			Budget: "Budget.exe",
			'a/b\\c:d*e?f"g<h>i|j': "a-b-c-d-e-f-g-h-i-j.exe",
			"ends. . .": "ends.exe",
			"...": "App.exe",
			CON: "CON-.exe",
			"con.txt": "con-.txt.exe",
			"LPT1 .x": "LPT1- .x.exe",
			"COM¹": "COM¹-.exe",
			Concert: "Concert.exe",
			"..\\..\\evil": "..-..-evil.exe",
			"Überweisung 家 🦊": "Überweisung 家 🦊.exe",
		};
		for (const [name, file] of Object.entries(names)) assert.equal(exeName(name), file);
		assert.ok(Buffer.byteLength(exeName("🦊".repeat(80))) <= 204, "80 foxes are 320 bytes, a file's name takes 255");
	});
});

describe("a picture", () => {
	it("is taken at its size, without what doesn't draw it", () => {
		const plain = png(32);
		assert.deepEqual(Buffer.from(checkedPng(plain, 32)), plain);
		const text = chunk("tEXt", Buffer.from("Comment\0secret"));
		const more = Buffer.concat([plain.subarray(0, 33), text, plain.subarray(33)]);
		assert.deepEqual(Buffer.from(checkedPng(more, 32)), plain);
	});

	const bad = (name: string, bytes: () => Uint8Array, why: RegExp) =>
		it(`is refused: ${name}`, () => assert.throws(() => checkedPng(bytes(), 32), why));
	const header = (change: (head: Buffer) => void) => () => {
		const head = Buffer.from(png(32).subarray(16, 29));
		change(head);
		return Buffer.concat([png(32).subarray(0, 8), chunk("IHDR", head), png(32).subarray(33)]);
	};
	const drawn = (pixels: Uint8Array) => () =>
		Buffer.concat([
			png(32).subarray(0, 33),
			chunk("IDAT", deflateSync(pixels, { level: 9 })),
			chunk("IEND", Buffer.alloc(0)),
		]);
	bad("another size", () => png(48), /not 32 pixels/);
	bad("no PNG", () => Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), /no PNG/);
	bad("nothing", () => Buffer.alloc(0), /no PNG/);
	bad("cut off", () => png(32).subarray(0, 60), /cut off/);
	bad("without its end", () => png(32).subarray(0, -12), /cut off/);
	bad("a file behind it", () => Buffer.concat([png(32), Buffer.from("MZ")]), /something follows/);
	bad("a wrong checksum", () => png(32).with(20, 9) as Uint8Array, /damaged/);
	bad(
		"a palette",
		header((head) => head.writeUInt8(3, 9)),
		/colours/,
	);
	bad(
		"16 bits a channel",
		header((head) => head.writeUInt8(16, 8)),
		/colours/,
	);
	bad(
		"interlaced",
		header((head) => head.writeUInt8(1, 12)),
		/kept in a way/,
	);
	bad("half its pixels", drawn(Buffer.alloc(16 * 129)), /missing/);
	bad("a bomb", drawn(Buffer.alloc(200_000_000)), /pixels are damaged/);
	bad("too many bytes", () => Buffer.concat([png(32), Buffer.alloc(1_000_000)]), /too large/);

	it("comes in every size, in order", () => {
		assert.deepEqual([...checkedIcon(ICON).keys()], [...ICON_SIZES]);
		assert.throws(() => checkedIcon(ICON.slice(1)), /missing/);
		assert.throws(() => checkedIcon([...ICON].reverse()), /pixels/);
	});
});

describe("an icon's file", () => {
	const pictures = checkedIcon(ICON);

	it("is an .ico whose entries lead to the PNGs up to 256", () => {
		const ico = Buffer.from(icoFile(pictures));
		assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 5]);
		let end = 6 + 16 * 5;
		for (const [at, size] of [16, 32, 48, 128, 256].entries()) {
			const entry = 6 + 16 * at;
			assert.deepEqual([ico[entry], ico[entry + 1]], [size % 256, size % 256]);
			assert.deepEqual([ico.readUInt16LE(entry + 4), ico.readUInt16LE(entry + 6)], [1, 32]);
			const [length, offset] = [ico.readUInt32LE(entry + 8), ico.readUInt32LE(entry + 12)];
			assert.equal(offset, end);
			assert.deepEqual(ico.subarray(offset, offset + length), Buffer.from(pictures.get(size)!));
			end = offset + length;
		}
		assert.equal(end, ico.length);
	});

	it("is an .icns whose parts are PNGs of the sizes their names stand for", () => {
		const icns = Buffer.from(icnsFile(pictures));
		assert.equal(icns.toString("latin1", 0, 4), "icns");
		assert.equal(icns.readUInt32BE(4), icns.length);
		const sizes: Record<string, number> = {};
		for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) {
			const picture = icns.subarray(at + 8, at + icns.readUInt32BE(at + 4));
			sizes[icns.toString("latin1", at, at + 4)] = picture.readUInt32BE(16);
		}
		assert.deepEqual(sizes, { ic11: 32, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512 });
	});
});

describe("app.json", () => {
	const app = { id: ID, name: "Müllers 家 🦊", url: URL_ };

	it("holds the app, and its start only when it has one", () => {
		assert.deepEqual(JSON.parse(Buffer.from(appJson(app)).toString()), { v: 1, ...app });
		const start = "https://pi.example.test/_pi-roam/sign-in/desktop-app/#k3v9x2m4q8.x";
		assert.deepEqual(JSON.parse(Buffer.from(appJson({ ...app, start })).toString()), { v: 1, ...app, start });
	});

	it("is made for https and this computer alone", () => {
		for (const url of ["http://127.0.0.1:8799/x", "http://localhost/x", "http://[::1]:1/x"]) appJson({ ...app, url });
		for (const url of [
			"http://pi.example.test/",
			"file:///etc/passwd",
			"javascript:alert(1)",
			"http://localhost.evil.test/",
		])
			assert.throws(() => appJson({ ...app, url }), /https/);
	});

	it("is not made with a start elsewhere, a bad id or a bad name, and never says the start", () => {
		const start = "https://evil.test/#k3v9x2m4q8.SECRET";
		assert.throws(
			() => appJson({ ...app, start }),
			(error: Error) => !error.message.includes("SECRET"),
		);
		for (const id of ["short", "UPPERCASE123", "../../../etc1", "a b c d e f g"])
			assert.throws(() => appJson({ ...app, id: id as AppId }));
		for (const name of ["", " a", "a\n", "x".repeat(81), "\u202ea"]) assert.throws(() => appJson({ ...app, name }));
	});

	it("gets ids the launchers take, never one twice", () => {
		const made = Array.from({ length: 1000 }, newAppId);
		for (const id of made) assert.match(id, APP_ID);
		assert.equal(new Set(made).size, made.length);
	});
});

describe("a Windows download", () => {
	it("is the launcher, app.json, the icon, both lengths and the magic, to the byte", () => {
		const [exe, json, ico] = [Buffer.from("MZ launcher"), Buffer.from('{"v":1}'), Buffer.from([0, 0, 1, 0, 9])];
		const file = Buffer.from(windowsDownload(exe, json, ico));
		assert.equal(file.toString("latin1", file.length - 8), "PIAPP001");
		const icoLength = file.readUInt32LE(file.length - 12);
		const jsonLength = file.readUInt32LE(file.length - 16);
		assert.deepEqual([jsonLength, icoLength], [json.length, ico.length]);
		const icoAt = file.length - 16 - icoLength;
		assert.deepEqual(file.subarray(icoAt, icoAt + icoLength), ico);
		assert.deepEqual(file.subarray(icoAt - jsonLength, icoAt), json);
		assert.deepEqual(file.subarray(0, icoAt - jsonLength), exe);
	});
});

describe("the Mac's files", () => {
	it("have the name in Info.plist as text, whatever it holds", () => {
		const plist = infoPlist("<string>{{id}}</string><string>{{name}}</string>", ID, `</string>&"'{{id}}$&`);
		assert.equal(plist, `<string>${ID}</string><string>&#60;/string&#62;&#38;&#34;&#39;{{id}}$&#38;</string>`);
	});

	it("reach the script as base64 alone, and one it asks for that nobody has is an error", () => {
		const files = new Map([["app.json", Buffer.from("'; rm -rf ~; '$(id)`id`")]]);
		assert.match(downloadScript("x='{{app.json}}'", files), /^x='[A-Za-z0-9+/=]+'$/);
		assert.throws(() => downloadScript("{{other}}", files), /other/);
	});
});

describe("a launcher's answer", () => {
	it("is its last line", () => {
		assert.deepEqual(answerOf('noise\r\n{"ok":true,"shortcuts":["C:\\\\x"]}\r\n\r\n'), { ok: true });
		assert.deepEqual(
			answerOf('{"ok":true,"app":null,"told":false}\n'),
			{ ok: true },
			"what else is said is no matter",
		);
		assert.deepEqual(answerOf('{"ok":true}\n{"ok":false,"error":"no"}'), { ok: false, error: "no" });
	});

	it("is none when it is anything else", () => {
		for (const out of ["", "done", "{}", "null", '"x"', '{"ok":"true"}', '{"ok":false}', '{"ok":true}\nPanic!'])
			assert.equal(answerOf(out), undefined, out);
	});
});

describe("the address an app opens", () => {
	const hosts = new Set(["pi.example.test", "lan.test:8443"]);
	const hosted = "https://pi.example.test";

	it("is the host name the page is at, else the public one", () => {
		assert.equal(appOrigin({ admitted: "https://lan.test:8443", hosts, hosted }, undefined), "https://lan.test:8443");
		assert.equal(appOrigin({ admitted: "http://127.0.0.1:8799", hosts, hosted }, undefined), hosted);
		assert.equal(appOrigin({ admitted: undefined, hosts, hosted }, 8799), hosted);
	});

	it("is never a relay's or an unknown host's", () => {
		assert.equal(appOrigin({ admitted: "https://relay.example.net", hosts, hosted }, undefined), hosted);
		assert.equal(hostOrigin({ admitted: "https://relay.example.net", hosts, hosted: undefined }), undefined);
	});

	it("is loopback for the Pi's own computer alone", () => {
		const none = { admitted: "http://127.0.0.1:8799", hosts: new Set<string>(), hosted: undefined };
		assert.equal(appOrigin(none, 8799), "http://127.0.0.1:8799");
		assert.throws(() => appOrigin(none, undefined), /no address of its own/);
	});
});

describe("an app's key", () => {
	it("is an app's id and a secret, nothing else", () => {
		assert.deepEqual(appKey("k3v9x2m4q8.abc.def"), { app: ID, secret: "abc.def" });
		for (const text of [
			undefined,
			null,
			42,
			{},
			"",
			".",
			"k3v9x2m4q8",
			".abc",
			"K3V9X2M4Q8.a",
			"../../x12345.a",
			"a".repeat(300),
		])
			assert.equal(appKey(text), undefined, String(text));
	});
});
