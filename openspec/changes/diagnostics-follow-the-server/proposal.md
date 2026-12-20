## Why

On a phone, a server upgrade left the workspace drawn far down the screen with a dead Close button, and nothing recorded why. The only diagnostics switch is on the Desktop app's own page, covers only that app, and cannot be reached from a phone. People expect diagnostics to belong to the server they are using, and having one switch per device as well would be confusing.

## What Changes

- Each server, Local included, gets one **Diagnostics** switch on its Settings page, off by default, usable from any device that may change its settings.
- While it is on, the server writes a bounded diagnostics log: its own performance when diagnostics start and when clients come and go, and the layout reports its browser and phone clients send.
- Browser and phone clients report viewport, frame and tap geometry on layout events while the switch is on. They send nothing, and listen for nothing, while it is off.
- Terminay Desktop has no switch of its own. Its performance collector runs while any server connected in one of its windows has diagnostics on, and still writes only to the Mac's Diagnostics folder.
- **BREAKING** (Desktop): the This Mac > Diagnostics page is removed. The old preference is not carried over, so a person who had it on turns on Local's switch.
- In `terminay.com`, the manager follows the visual viewport's offset only while the session is editing text, otherwise fills its page with plain CSS, and passes its own geometry to the session when the session asks for it.

## Capabilities

### New Capabilities
- `server-diagnostics`: the per-server switch, the log it controls, and what clients report.

### Modified Capabilities
- `local-desktop-diagnostics`: the Desktop collector follows the connected servers' switch instead of a device preference.
- `settings-shortcuts-and-desktop-integration`: the Diagnostics category belongs to each server.
- `remote-access`: when the manager follows the visual viewport, and the framed layout messages.

## Impact

- `packages/protocol`, `packages/server-core`, `apps/terminay-server`, `electron/`, `src/`.
- The open change `settings-server-rail` states the opposite placement; its delta is corrected here.
- `terminay.com`: `app/src/managerSessionHost.js`, `sessionFramedHost.js`, `framedHostProtocol.js`.
