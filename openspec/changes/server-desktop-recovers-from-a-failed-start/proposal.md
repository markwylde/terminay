## Why

On a developer machine the server desktop showed "The desktop could not start — The display server did not start." and pressing **Try again** changed nothing, however often it was pressed. Once the cause was cleared by hand, the desktop failed again with "The desktop session stopped repeatedly … cannot open display: :786".

Four faults combined:

1. **Try again never retried.** For a failed start the button asked only for the status. The server reused the live holder, which had already given up and stays in `failed` for good, so the same failure came back every time.
2. **The reason hid the cause.** The holder waits for the display's sockets with a directory watch. The account had used every inotify instance, so creating the watch threw at once. The holder took that for a failed start, killed the display server before it printed anything, and reported only "did not start".
3. **The cookie did not follow the display number.** The authority cookie file is written once and kept across restarts, but its entry names the display number. When the remembered number was taken and the desktop moved from `:765` to `:786`, clients looked up `:786`, found no entry, and were refused, so the session stopped repeatedly.
4. **Tests left desktops behind.** Every standalone server starts the desktop on a host that has the programs, and the holder is built to outlive its server. Standalone server tests killed before their cleanup ran left 21 display servers, 67 holders and their desktop sessions running for days. Those are what used up the inotify instances.

## What Changes

- **Try again** after a failed start sends `server.desktop.enable`. Turning on a desktop whose holder has failed stops that holder, and the next look starts a fresh one. Asking for the status alone still never restarts anything, so a failure cannot loop.
- The holder waits for the display's sockets by polling when the host cannot give it a directory watch. A failed start names its cause: the display server's last output, the time it was given, or the error that stopped the wait.
- Before each start of the display server the holder makes sure the cookie file holds an entry for the display number in use. It writes the same cookie again for a new number, so the cookie stays the same across restarts.
- The holder creates only its own directory and never its parents, so a holder that starts after its data directory was removed fails instead of recreating it and living on unowned.
- Standalone server tests that are not about the desktop start their server with the desktop turned off, using the existing off record.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-desktop`: adds requirements that a failed start can be retried from the client, that a failed start names its cause, that the authority cookie follows the display number, and that a holder never recreates a removed data directory.

## Impact

- `packages/server-core/src/serverDesktop/holder.ts`: `pathAppears` falls back to polling, failure reasons, `prepareCookie`, non-recursive directory creation.
- `packages/server-core/src/serverDesktop/x11.ts`: `readXauthorityCookie` can read the cookie for any display.
- `packages/server-core/src/serverDesktop/service.ts`: `enable` restarts a failed holder.
- `src/workspace/serverDesktop/ServerDesktopViews.tsx`: **Try again** for a failed start calls turn on.
- `apps/terminay-server/test/*`: standalone tests start with the desktop off.
- No protocol change. An older server answers `enable` with a refresh, which is what **Try again** did before.
