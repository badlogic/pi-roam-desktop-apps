// A widget that measures its frame once, as it starts, and then waits for `resize`, stays at no size at all in some
// windows: a widget's frame is a process of its own, whose script may run before the browser has told it its size; and a
// size that comes before the frame was first laid out is not announced. Nothing outside sees it happen. So once a widget
// has loaded in an app's window its frame loses a pixel for a moment, and it hears of its size in any case.

/** How long the pixel is gone: a slow phone has to have laid the frame out meanwhile. */
const MOMENT_MS = 300;

/** Has each widget loaded in `window`, an element, told its size once more (its `ref`). */
export function tellSizes(window: HTMLElement | null): (() => void) | undefined {
	if (window === null) return undefined;
	const loaded = ({ target }: Event) => {
		if (!(target instanceof HTMLIFrameElement) || !target.matches("[data-html-widgets-frame]")) return;
		// It fills what is there, whatever its height says.
		target.style.marginBlockEnd = "1px";
		// Counted from a drawn frame: a window in the background draws none, and both changes would pass unseen.
		requestAnimationFrame(() =>
			setTimeout(() => {
				target.style.marginBlockEnd = "";
			}, MOMENT_MS),
		);
	};
	// A frame's `load` doesn't bubble.
	window.addEventListener("load", loaded, true);
	return () => window.removeEventListener("load", loaded, true);
}
