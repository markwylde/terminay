## Why

If the connection drops while Chat reads an edited bot message, the message disappears and stays missing after reconnecting. A new message can be missed the same way. Chat drops the row and advances past the event even when the server has not said the message is gone. This reproduces issue #1478.

## What Changes

- Keep a previously displayed message when its event-triggered read fails without confirming that the message is gone.
- Resume from the unread events so Chat picks up missed edits, new posts, and thread updates on reconnect.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots` specifies how Chat recovers from failed reads prompted by message events.

## Impact

Bot Chat's renderer event loop and its Chromium harness.
