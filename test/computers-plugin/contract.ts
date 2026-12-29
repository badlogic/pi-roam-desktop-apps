// A computer for the tests: a folder of this machine that passes for a Windows PC, a Mac or a Linux box.

import { editor, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";

export const testPlugin = plugin("test.computers");

/** `plays`: `windows`, `macos-15`, `macos-12` or `linux`; `home`: its folder. */
export const ComputerInput = obj({ plays: str(), home: str() });

export const Computer = testPlugin.thing("computer", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor },
	input: ComputerInput,
	ticks: {},
});
