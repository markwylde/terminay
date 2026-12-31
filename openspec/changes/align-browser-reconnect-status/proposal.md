## Why

After a browser workspace loses its connection, the panel can show moving dots and say it is reconnecting while assistive technology sees an idle region and receives the previous transport failure as an alert. The raw error gives the user little guidance on what to do next.

## What Changes

- Say “Trying to reconnect” while another attempt is under way or scheduled. Use the same state for the loading dots, the busy flag and the polite status announcement.
- Show plain-language guidance and the **Retry now** action from the desktop and phone mockups. Keep the latest error available under **Technical details**.
- Settle to an idle failure panel when automatic retries stop. Restore the workspace when an attempt succeeds.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts` gains a browser workspace reconnect feedback requirement alongside its browser pairing and reconnect journeys.

## Impact

The server-bundled browser workspace shell, its styles, and its Playwright coverage change. Connection scheduling and transport are governed by the existing connection lifecycle.
