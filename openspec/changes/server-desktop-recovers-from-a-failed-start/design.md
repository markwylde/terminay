## Context

The server desktop (change `add-server-desktop`, ADR-0145, ADR-0146) runs as a detached holder that starts Xtigervnc through the network-denying launcher and supervises the desktop session. The server adopts the holder through an authenticated control socket, and the holder outlives server restarts on purpose. A holder that gives up publishes `failed` and stays alive in that phase.

## Decisions

### Retry is an explicit command, never a side effect of status

`server.desktop.status` runs on every state event. If status restarted a failed holder, a start that always fails would loop without end. So the restart belongs to `server.desktop.enable`, an explicit user action that already means "the desktop should be running". The client's **Try again** for a failed start sends `enable`. The **Check again** action for missing programs keeps sending `status`. An older server answers `enable` with a refresh, which is the old behaviour, so client and server need no version check.

Boundary: `enable` keeps its existing authority checks (write scope, a connection that is not narrowed). No new operation is added.

### Waiting for the sockets degrades to polling

`fs.watch` throws synchronously when the account has no inotify instance or watch left. The holder treats that as "no watch" and polls every 100 ms within the same 20 s bound. The failure reason separates three cases: the display server exited (its last log lines, or its exit status), it never answered (the bound), or waiting itself failed (the error).

### The cookie follows the display number, the secret does not change

Clients choose an `.Xauthority` entry by display number. ADR-0145 and the desktop spec keep the cookie the same across restarts. Before each display start the holder checks for an entry for the current number. If there is none, it writes one with the existing cookie bytes, or fresh bytes when there is no readable cookie, and replaces the file with an atomic rename at mode 0600. The cookie never appears in arguments, logs or messages (ADR-0145).

### A holder never recreates a removed data directory

The holder ends itself when its secret disappears. That rule fails if the holder recreates the directory, which a recursive `mkdir` does when the data root is removed between spawn and start. The holder now creates only its own directory, and its parent must already exist. The server side still creates the directory before spawning.

### Tests start their server with the desktop off

The holder outliving its server is the product contract, so a test killed before cleanup cannot be fixed inside the product. Tests that do not exercise the desktop write the existing off record (`server-desktop-off`) before starting, which is the same state **Turn off** leaves behind. The desktop's own tests still start one and stop it in their cleanup.

## Risks

- A fresh holder after **Try again** may fail the same way. The user then sees the new, specific reason instead of a stale one.
