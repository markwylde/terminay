/**
 * Which terminals hold an attachment (ADR-0168).
 *
 * On a connection that crosses a network, a terminal nobody can see costs
 * bytes for nothing: every redraw it prints is sent, and every page load
 * hydrates it from a full checkpoint. Such a terminal is parked: it lets its
 * attachment go, keeps its emulator and the position it last rendered, and
 * resumes from there when it is shown.
 */

/** The part of a host context that says where the connection goes. */
export type ParkingHostContext =
	| { readonly profile?: { readonly isLocal: boolean } }
	| undefined;

/**
 * Whether terminals off screen park on this connection. Only a connection
 * known not to be the desktop's own local server parks; one whose host is
 * unknown keeps every terminal attached, as a local one does.
 */
export function shouldParkOffscreenTerminals(
	hostContext: ParkingHostContext,
): boolean {
	return hostContext !== undefined && hostContext.profile?.isLocal !== true;
}

/** Whether a terminal panel holds its attachment now. */
export function holdsTerminalAttachment(
	state: Readonly<{
		parkOffscreenTerminals: boolean;
		workspaceVisible: boolean;
		panelVisible: boolean;
	}>,
): boolean {
	return (
		!state.parkOffscreenTerminals ||
		(state.workspaceVisible && state.panelVisible)
	);
}
