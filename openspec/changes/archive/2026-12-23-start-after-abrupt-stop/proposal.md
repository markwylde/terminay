## Why

A bot whose container is stopped abruptly (power loss, a killed container engine machine, SIGKILL) can never start again: every start exits with code 78 until the user recreates the container (#1452). The browser service's socket stays on the container's own disk and the next bind fails with "Address already in use".

## What Changes

- Container start removes the desktop sockets, display lock and session bus address a previous run left behind, before any desktop service starts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-environment`: a container starts again after an abrupt stop.

## Impact

`docker/terminay-bot/bin/terminay-init` (`prepare_dirs`) and `packages/server-core/test/bot-init.test.mjs`. The fix is in the bot image, so existing containers get it when they follow the new image.
