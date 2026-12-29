// A failure said twice: in English for logs, and as a message for the person.

import { invalid, isChordError, type MessageData } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

/** A refusal in the plugin's words. */
export function refused(text: string, message: MessageData) {
	return invalid("args", `desktop-apps: ${text}`, { message });
}

/** Nobody knows whether the computer did what it was asked: the connection ended before it answered. */
export class Unsure extends Error {}

/** The computer can't be reached now: it is off, or its connection is. Its message is for logs; no person reads it. */
export class Unreachable extends Error {}

/** What a person reads when computer `computer` can't be reached. */
export function unreachable(computer: string, error?: unknown) {
	const why = error instanceof Error ? `: ${error.message}` : "";
	return refused(`${computer} can't be reached${why}`, messages.message("unreachable", computer));
}

/** Why something failed, as its person reads it: a refusal's own words, else what the computer said. */
export function wordsOf(error: unknown): MessageData {
	return hasWords(error)
		? error.details.message
		: messages.message("launcherFailed", error instanceof Error ? error.message : String(error));
}

/** Whether `error` is a refusal that says why to its person. */
export function hasWords(error: unknown): error is { readonly details: { readonly message: MessageData } } {
	return (
		isChordError(error) && (error.details as { readonly message?: MessageData } | undefined)?.message !== undefined
	);
}
