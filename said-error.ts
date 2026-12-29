// A failure said twice: in English for logs, and as a message for the person.

import { invalid, isChordError, type MessageData } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

/** A refusal in the plugin's words. */
export function refused(text: string, message: MessageData) {
	return invalid("args", `desktop-apps: ${text}`, { message });
}

/** Nobody knows whether the computer did what it was asked: the connection ended before it answered. */
export class Unsure extends Error {}

/** Why something failed, as its person reads it: a refusal's own words, else what the computer said. */
export function wordsOf(error: unknown): MessageData {
	const details = isChordError(error) ? (error.details as { readonly message?: MessageData } | undefined) : undefined;
	return (
		details?.message ?? messages.message("launcherFailed", error instanceof Error ? error.message : String(error))
	);
}
