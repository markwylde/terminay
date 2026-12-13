/**
 * A view types into its terminal only while the person is using it: its
 * frame holds the focus, which a click or Tab into the view gives. The
 * sandbox proxy also asks Chromium for a user activation, but that can be
 * present in a frame nobody touched; a view that sends as soon as it loads,
 * with the focus still in the terminal, is refused here (terminal-app-windows).
 */
export function refuseUnlessFocused(frame: HTMLIFrameElement | null): void {
	const owner = frame?.ownerDocument;
	if (frame === null || owner === undefined || owner.activeElement !== frame || !owner.hasFocus())
		throw new Error('Message sending denied: the view is not in use');
}
