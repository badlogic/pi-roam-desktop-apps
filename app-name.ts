// An app's name: what the launchers take, and the name of a Windows download. Pure, for the server and the page.

/** The most a name holds, in code points. */
export const NAME_MAX = 80;

// Control characters, line and paragraph separators, and what turns the reading direction around: with it a name could
// pass for another. The joiner in emoji (U+200D) stays.
const NEVER = /[\p{Cc}\u2028\u2029\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\ufeff]+/gu;

/** `text` as a name: what a name can't hold taken out, one space between words, cut to the most a name holds. */
export function cleanName(text: string): string {
	const words = text.toWellFormed().replace(NEVER, " ").replace(/\s+/gu, " ").trim();
	const points = [...words];
	return points.length <= NAME_MAX ? words : points.slice(0, NAME_MAX).join("").trim();
}

/** Names Windows keeps for its devices, whatever follows a dot. */
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9\u00b9\u00b2\u00b3])\s*(\.|$)/i;

/** The most bytes of a file's name, with room for " (1)" and ".exe": a file system takes 255. */
const FILE_BYTES = 200;

/** The file `name` is downloaded as on Windows. */
export function exeName(name: string): string {
	let stem = cleanName(name).replace(/[<>:"/\\|?*]/g, "-");
	while (Buffer.byteLength(stem) > FILE_BYTES) stem = [...stem].slice(0, -1).join("");
	stem = stem.replace(/[. ]+$/, "");
	if (stem === "") stem = "App";
	return `${RESERVED.test(stem) ? stem.replace(/^[^. ]+/, "$&-") : stem}.exe`;
}
