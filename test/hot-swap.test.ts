// Pi Roam's probe on this plugin: applied again and again on a real server and page, every replaced generation goes.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { hotSwapProbe } from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./world.ts";

/** It builds and applies three times: some 10 s alone, far more under load. */
it("keeps at most the current and the previous generation", { timeout: 600_000 }, async () => {
	const plugin = await pluginCopy();
	try {
		const report = await hotSwapProbe({ lane: "idle", plugins: [plugin] }, context);
		assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
	} finally {
		await rm(plugin, { recursive: true, force: true });
	}
});
