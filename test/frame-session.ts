// DevTools on a widget's frame. Its sandbox gives it a process of its own, which the page's DevTools don't see into, so
// this speaks to the frame's own target.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

type Answer = { readonly id?: number; readonly result?: unknown; readonly error?: { readonly message: string } };

export type FrameSession = {
	call(method: string, params?: object): Promise<unknown>;
	/** The value of `expression` in the frame (awaited). */
	evaluate<T>(expression: string): Promise<T>;
	/** Waits until `expression` is truthy in the frame. */
	wait(expression: string): Promise<void>;
	close(): void;
};

/** A session on the widget frame of `browser`'s page, once the frame is there. */
export async function frameSession(browser: Browser): Promise<FrameSession> {
	const { origin } = new URL(await browser.evaluate<string>("location.href"));
	let frame: string | undefined;
	while (frame === undefined) {
		const { targetInfos } = (await browser.callBrowser("Target.getTargets")) as {
			readonly targetInfos: readonly { readonly type: string; readonly url: string; readonly targetId: string }[];
		};
		frame = targetInfos.find(({ type, url }) => type === "iframe" && url.startsWith(origin))?.targetId;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	const socket = new WebSocket(`ws://127.0.0.1:${await portOf(browser)}/devtools/page/${frame}`);
	await new Promise((resolve, reject) => {
		socket.onopen = resolve;
		socket.onerror = () => reject(new Error("no DevTools on the frame"));
	});
	const waiting = new Map<number, (answer: Answer) => void>();
	socket.onmessage = ({ data }) => {
		const answer = JSON.parse(String(data)) as Answer;
		if (answer.id !== undefined) waiting.get(answer.id)?.(answer);
	};
	let last = 0;
	const call = (method: string, params: object = {}) =>
		new Promise((resolve, reject) => {
			const id = ++last;
			waiting.set(id, ({ result, error }) => {
				waiting.delete(id);
				if (error === undefined) resolve(result);
				else reject(new Error(`${method}: ${error.message}`));
			});
			socket.send(JSON.stringify({ id, method, params }));
		});
	const evaluate = async <T>(expression: string): Promise<T> => {
		const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
		const { result, exceptionDetails } = (await call("Runtime.evaluate", params)) as {
			readonly result: { readonly value: T };
			readonly exceptionDetails?: object;
		};
		if (exceptionDetails !== undefined) throw new Error(JSON.stringify(exceptionDetails));
		return result.value;
	};
	return {
		...{ call, evaluate, close: () => socket.close() },
		wait: async (expression) => {
			while (!(await evaluate(expression))) await new Promise((resolve) => setTimeout(resolve, 20));
		},
	};
}

/** The port `browser`'s Chromium answers DevTools on: in a file of the profile it runs on. */
async function portOf(browser: Browser): Promise<string> {
	const { processInfo } = (await browser.callBrowser("SystemInfo.getProcessInfo")) as {
		readonly processInfo: readonly { readonly type: string; readonly id: number }[];
	};
	const { id } = processInfo.find(({ type }) => type === "browser")!;
	const command = execFileSync("ps", ["-ww", "-o", "args=", "-p", String(id)], { encoding: "utf8" });
	const profile = /--user-data-dir=(\S+)/.exec(command)![1]!;
	return readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]!;
}
