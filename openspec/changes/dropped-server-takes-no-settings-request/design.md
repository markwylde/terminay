## Context

Settings stays on a dropped server, but the clients it is handed for settings, shell profiles, AI, diagnostics and remote access are built from the selector's connection, which falls back to another usable server. The boundary is the server one: what a server stores is read and changed on that server only. What this device stores uses no server.

## Goals / Non-Goals

**Goals:** nothing the Settings window asks on behalf of the shown server reaches another one; device settings keep working meanwhile.

**Non-Goals:** the workspace behind Settings, whose own settings client keeps following the selector.

## Decisions

1. **The Settings window's clients are built from the shown server's connection**, or from a client that refuses every request while it has none. This covers a dropped primary server too. *Alternative:* record the opening server as the rail's choice; rejected, the selector still falls back, so the clients would still be another server's. *Alternative:* copy the macro libraries' `client | undefined`; rejected, device pages share these props and would lose controls.
2. **The unavailable page has no reset.** It shows a server that is asked nothing.
3. **A device change is read back from the device** when the server cannot be read, so it shows on the page.
4. **Settings opens on the active tab's server even when it is already away**, rather than on the selector's fallback.
5. **A settings client remembers what the Desktop host last said of the device**, so one made after a drop does not start from defaults and write them back.
6. **A server is written only a draft read from it.** The page can hold values from while the server was away; a change made before the new read answers is refused and said so.
