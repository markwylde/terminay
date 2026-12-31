## Context

The server-bundled workspace uses one registry for browser and Desktop connections. A failed browser attempt can leave the disconnected panel in the reconnecting phase during backoff. The loading dots follow that phase, the live region only treats initial connection as busy, and the error appears as a raw alert.

## Goals / Non-Goals

**Goals:** Align the browser panel’s heading, dots and busy flag through the attempt and its result. Preserve the latest diagnostic and keep recovery controls reachable on touch and with a keyboard.

**Non-Goals:** Connection scheduling, transport, Desktop recovery, and the connected workspace’s lost-connection strip are outside this change.

## Decisions

- Use the installed browser host to select the browser presentation. Use the registry phase and retained error to distinguish a first connection from reconnecting. Both the scheduled retry and connecting with a previous browser error count as retrying. The browser registry keeps the previous error during manual attempts and clears it once the workspace is ready.
- Use the same presentation state for the visible heading, the status area’s `aria-busy` and decorative dots, and a persistent sibling `role="status"` outside the busy area. Announce the retry heading and its guidance during backoff, when the attempt starts, and the settled failure or update guidance if recovery stops. The registry snapshot exposes whether an attempt is already running so the announcement can distinguish it from backoff. Hide the mark and dots from assistive technology.
- Use the supplied retry copy after a retryable failure. If there is no previous error or the attempt is addressing a condition that stopped automatic recovery, say that Terminay is trying to reach the server. Omit the disclosure when there is no error.
- For an automatic retry that stops, retain “Connection unavailable” and the primary **Retry now** button. Guide the user to close another window when the connection limit is reached, or open a new pairing link when access must be restored. Keep the update presentation for an incompatible server and name the side that needs updating.
- Place the native **Technical details** disclosure and recovery controls outside the status region. Keep them mounted across retry transitions so focus and disclosure state survive. The connected workspace resumes its regular focus behavior on success. Use the design system’s primary button and let the connection panel and expanded diagnostics use the available pane, with no width cap on desktop or mobile.
- Keep this renderer presentation within the server-bundled workspace boundary defined by ADR-0047. Use the existing connection failure classification so the retry lifecycle and recovery guidance classify failures consistently.

## Risks / Trade-offs

- The registry may return to its connecting phase after a failed first attempt. A test gates the next attempt at the browser host boundary and verifies that the panel still presents a retry.
- A screen reader can defer announcements inside a busy region. The persistent polite region is outside the busy area and remains mounted while the workspace transitions.
