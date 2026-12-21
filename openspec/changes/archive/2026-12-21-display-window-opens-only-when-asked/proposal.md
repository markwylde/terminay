## Why

The "Display" settings window keeps opening on the desktop by itself, over whatever the user is doing (#1393).

It opens because the desktop's only screen appears to be unplugged and plugged in again. A desktop tab that is hidden or collapsed asks for a desktop of 0 by 0 pixels. The relay turns that into 1 by 1, which is smaller than the display server can make a screen, so the display server drops its output. When the tab has a size again the output returns, XFCE takes it for a new monitor, and XFCE's default answer to a new monitor is to open Display.

## What Changes

- A resize smaller than 32 pixels either way leaves the desktop at the size it has. The display server's output stays connected. The viewer stops asking for such a size, and the relay refuses it from any client.
- The desktop session, which the server desktop and every bot desktop share, never opens Display because an output appeared. This holds on desktops that already saved XFCE's own choice.
- Display still opens from the application menu, from a program, and from its keyboard shortcut.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-desktop`: a resize too small to show; when Display settings open.
- `bot-desktop`: when Display settings open.

## Impact

- `openspec/changes/add-server-desktop`: its delta and design, not yet archived, said the desktop could be one pixel each way. They now say 32.
- `packages/remote-desktop/src/server/index.ts`: the relay's resize admission.
- `packages/remote-desktop/src/ui/`: when the viewer asks the desktop to follow its size.
- `docker/terminay-bot/session/terminay-desktop-session`: the shared session script. The script is part of the bot image's fingerprint (ADR-0188), so bot images rebuild and idle bot containers are recreated once after the upgrade; a running desktop picks it up when it is next started.
