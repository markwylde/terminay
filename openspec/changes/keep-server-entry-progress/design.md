## Context

CI run 36738, attempt 1, waited 13 seconds for a status message while the test held the workspace module request. Both cases found the status element with empty text. The relevant observer, markup, and tests are identical on the HEX branch and its base. The original tests passed in a focused run on main and in six repetitions with four browser workers sharing two CPUs. The CI log records CPU contention, but does not establish which timing condition delayed that run. A controlled test on main reproduced the empty status by blocking parsing before the status element until the ten-second timer fired.

## Decisions

- The existing head script starts the deadline and observes the entry module before it can settle. At the deadline it writes the status immediately when the element is present. If parsing is still in progress, a mutation observer watches the document element for child changes and stops as soon as it publishes progress. The first readiness transition after parsing makes a final check and disconnects the observer. Capture the entry script's load and error events on the document. Browser verification shows the native script load reaches its target without reaching the window listener. Entry settlement cancels the timer, observation, and readiness listener before clearing the status and handling recovery.
- The initial document and same-origin startup script use the verified bundle and its existing script policy. Waiting for the status DOM node lets progress appear even while the pending module delays the document-ready event.
- The startup E2E tests hold the browser clock across the deadline. They assert the status is empty at 9,999 ms and announced at ten seconds. The late-markup tests hold the parser with a same-origin script request separate from the workspace entry, with the normal CSP. They exercise the browser module load event, failure after progress, and failure while the parser is still held. The ordinary success case also verifies the real workspace connects.

## Verification

The focused Docker suite checks regular startup, delayed markup, entry failure, and recovery on desktop and phone. The artifact contract continues to verify the observer's order and its inclusion in the bundle.
