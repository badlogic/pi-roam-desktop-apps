// The rules of app.json, start and Info.plist (docs/design.md, "app.json"), as `pi-app --check` applies them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { folder, launcher, sh } from "./lib.mjs";
import { icon, infoPlist } from "./plugin.mjs";

const id = "k3v9x2m4q8";
const url = "https://pi.example/at/w/a/t/b?app=c";
const check = (dir) => {
	const done = spawnSync(launcher, ["--check", dir], { encoding: "utf8" });
	return { ok: done.status === 0, out: done.stdout, why: done.stderr, code: done.status };
};
const taken = (what, options, fileName) =>
	test(`takes ${what}`, () => {
		const done = check(folder({ id, url, ...options }));
		assert.ok(done.ok, done.why);
		assert.equal(done.out, `${options.id ?? id}\n${fileName ?? options.name ?? "Budget"}\n`);
	});
const refused = (what, options, why) =>
	test(`refuses ${what}`, () => {
		const done = check(folder({ id, url, ...options }));
		assert.equal(done.code, 1, "exit code");
		assert.equal(done.out, "");
		assert.match(done.why, why);
		assert.equal(done.why.trim().split("\n").length, 1, "one line");
		// An error never quotes what it refuses: a start address is a secret.
		assert.doesNotMatch(done.why, /SECRET|:\/\//);
	});
const json = (app, name = "Budget") => ({ files: { "app.json": typeof app === "string" ? app : JSON.stringify(app), "Info.plist": infoPlist(id, name) } });
const base = { v: 1, id, name: "Budget", url };

taken("a usual app", {});
taken("the shortest and the longest id", { id: "a".repeat(10) });
taken("an id of 32", { id: "9".repeat(32) });
for (const good of ["https://pi.example", "https://pi.example:8443/x", "http://localhost/x", "http://localhost:4000/x", "http://127.0.0.1:1/x", "http://[::1]:4000/x", "HTTPS://PI.example/x", "https://xn--mnchen-3ya.example/%C3%BC?q=%22#h"])
	taken(`the address ${good}`, { url: good });
taken("an unknown field", json({ ...base, more: [1] }));

refused("no JSON", json("nope"), /not a JSON object/);
refused("an empty file", json(""), /not a JSON object/);
refused("an array", json("[]"), /not a JSON object/);
refused("half a file", json(JSON.stringify(base).slice(0, 40)), /not a JSON object/);
for (const v of [undefined, 2, 0, "1", true, null, 1.5]) refused(`version ${JSON.stringify(v)}`, json({ ...base, v }), /version/);
for (const bad of [undefined, 1, "", "a".repeat(9), "a".repeat(33), "ABCDEFGHIJ", "../../../../x", "abcdefghi.", "abcdefghiü", "abcdefghij\n", "１２３４５６７８９０"])
	refused(`the id ${JSON.stringify(bad)}`, json({ ...base, id: bad }), /id is not/);
refused("no name", json({ ...base, name: undefined }), /no name/);
refused("a name that is a number", json({ ...base, name: 5 }), /no name/);
refused("an empty name", json({ ...base, name: "" }), /1 to 80/);
refused("81 characters", json({ ...base, name: "x".repeat(81) }), /1 to 80/);
refused("81 code points of emoji", json({ ...base, name: "🧮".repeat(81) }), /1 to 80/);
for (const c of ["\n", "\t", "\0", "\x7f", "\x85", "\x1b"]) refused(`a name with ${JSON.stringify(c)}`, json({ ...base, name: `a${c}b` }), /control/);
for (const c of ["\u202a", "\u202b", "\u202c", "\u202d", "\u202e", "\u2066", "\u2067", "\u2068", "\u2069"])
	refused(`a name with U+${c.charCodeAt(0).toString(16)}`, json({ ...base, name: `a${c}b` }), /direction/);
for (const bad of [" a", "a ", "\u00a0a", "a\u3000", " "]) refused(`the name ${JSON.stringify(bad)}`, json({ ...base, name: bad }), /space/);

for (const bad of [
	"http://pi.example/x", "http://localhost.evil.example/", "http://127.0.0.1.evil.example/", "http://127.0.0.2/", "http://0.0.0.0/",
	"http://[::2]/", "http://10.0.0.1/", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "ftp://pi.example/",
	"about:blank", "/at/x", "pi.example", "", "https://", "https:///x", "https://pi.example:99999/", "https://pi.example/a b", "https://pi.example/ü",
	"https://user@pi.example/", "https://user:SECRET@pi.example/", "https://pi.example@evil.example/", `https://pi.example/${"x".repeat(9000)}`, 7, null, undefined,
])
	refused(`the address ${JSON.stringify(bad)?.slice(0, 60)}`, json({ ...base, url: bad }), /address/);

refused("a start address inside app.json", json({ ...base, start: "https://pi.example/#SECRET" }), /own file/);
taken("a start address on the app's origin", { start: "https://pi.example/_pi-roam/sign-in/desktop-app/#a.b" });
taken("one with a line end", { start: "https://pi.example/s#a.b\r\n" });
taken("one that names the usual port", { start: "https://pi.example:443/s#a.b" });
for (const bad of ["https://evil.example/#SECRET", "http://pi.example/#SECRET", "https://pi.example:8443/#SECRET", "https://sub.pi.example/#SECRET"])
	refused(`the start address ${bad}`, { start: bad }, /(another origin|neither https)/);
for (const bad of ["", "  \n", "SECRET", "https://pi.example/ #SECRET", "https://pi.example/#SECRET\nhttps://pi.example/#SECRET"])
	refused(`the start address ${JSON.stringify(bad)}`, { start: bad }, /start address is not/);
refused("a start address that is not text", { start: Buffer.from([0xff, 0xfe, 0x00]) }, /start address/);

refused("the Info.plist of another id", { files: { "Info.plist": infoPlist("otherother", "Budget") } }, /another app/);
refused("the Info.plist of another name", { files: { "Info.plist": infoPlist(id, "Other") } }, /another app/);
refused("an Info.plist that is none", { files: { "Info.plist": "<plist" } }, /can't be read/);
refused("an icon that is none", { files: { "app.icns": "PNG" } }, /not an icon/);
refused("half an icon", { files: { "app.icns": icon().subarray(0, 400) } }, /not an icon/);
for (const file of ["Info.plist", "app.icns", "app.json"]) refused(`a folder without ${file}`, { files: { [file]: null } }, new RegExp(`no ${file.replace(".", "\\.")}|can't be read`));

// The names of bundles.
for (const [name, file] of [
	["a/b:c", "a-b-c"], [".hidden", "-hidden"], ["..", "-."], ["/", "-"], ["Notes.", "Notes."], ["CON", "CON"], ["back\\slash", "back\\slash"],
	["😀".repeat(80), "😀".repeat(50)], ["漢".repeat(80), "漢".repeat(66)],
]) taken(`the name ${name.slice(0, 12)}`, { name }, file);
test("cuts a long name between whole characters", () => {
	const family = "👨‍👩‍👧‍👦"; // 7 code points, 25 bytes
	const done = check(folder({ id, url, name: family.repeat(11) }));
	assert.equal(done.out, `${id}\n${family.repeat(8)}\n`);
});

test("without a folder it says so", () => assert.equal(spawnSync(launcher, ["--check"]).status, 1));
test("is for both processors, macOS 14, and small", async () => {
	const { statSync } = await import("node:fs");
	assert.match(sh("lipo", "-archs", launcher).out.trim().split(" ").sort().join(" "), /^arm64 x86_64$/);
	for (const arch of ["arm64", "x86_64"]) assert.match(sh("otool", "-arch", arch, "-l", launcher).out, /minos 14\.0/);
	assert.ok(statSync(launcher).size < 1_500_000, `${statSync(launcher).size} bytes`);
	assert.equal(sh("codesign", "--verify", "--strict", launcher).code, 0);
});
