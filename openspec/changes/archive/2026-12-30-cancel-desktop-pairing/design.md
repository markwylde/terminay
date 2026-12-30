## Context

Desktop persists the enrolled profile before reconnecting. The Electron host owns the connection and the workspace switch. The renderer can cancel an attempt by its ID through the existing host action.

## Goals

- Carry that cancellation through reconnect and remote launch preparation.
- Keep the saved server and leave the current presentation intact when cancellation wins.

## Decisions

- Pass the attempt signal through the authenticated lane setup and any identity fetch during launch preparation. Keep ownership of the transport in the preparing code until it returns, and close it if preparation fails or cancellation is observed there.
- Check the signal again before mounting. A connection that finishes concurrently with cancellation can return a transport, so pairing must dispose of that result before rejecting with the cancellation message.
- Retire the attempt by its ID and signal from the cancellation registry immediately before closing auxiliary windows or changing the workspace binding. Mount hands the transport to the window and can span an asynchronous document load. Retiring the attempt at that boundary protects the handed-off transport from a late Cancel or closure of the window that started pairing.
- Suppress connection loss and recovery notices for a cancelled attempt. Keep the failure path for genuine connection and mount errors.

## Risks and Trade-offs

The cancellation boundary is the start of the workspace switch. A cancellation delivered during the subsequent document load cannot undo window actions that have already committed.
