# ADR-0161: An agent opens a server desktop tab through its client and learns only the desktop's state

Status: accepted, supersedes ADR-0146 in part
Date: 2026-12-02
Supersedes: ADR-0146 (decision 2, only its clause that MCP principals learn nothing of the desktop's state; every other decision continues)

## Context

Agents arrange a project's tabs through the MCP workspace view, which the agent's client applies (ADR-0070). They cannot open a server desktop tab, so a request such as "put the VM in the bottom-right pane" fails. When the desktop is off, the agent cannot know that or tell the user.

ADR-0146 decision 2 refuses every desktop operation to a connection narrowed to an MCP principal, and says those refusals do not reveal the desktop's state. A desktop tab is device-local presentation that the server does not know about, and it opens its stream on the window's own full connection. Telling an agent the desktop is off contradicts the second half of decision 2, so that clause is revisited here.

## Decision

1. **Opening a desktop tab is a workspace view operation.** `open_desktop` is applied by the agent's client as the `openDesktop` op. The client adds the same device-local tab the user opens by hand, for the window's current server, and places it as `move_tab` would. The server records nothing.
2. **An MCP principal still calls no desktop operation.** The client's own connection opens the stream, as it does for the user. Status reads, turning the desktop on or off, setup, taking control, and every frame, clipboard message and input event stay out of the MCP surface.
3. **An agent learns the desktop's state, and only that.** The server reads it from its own desktop service, never from the client and never by re-examining the host. It reports a value from a closed set (`ready`, `off`, `needs-setup`, `setting-up`, `failed`, `unsupported`, `unknown`) and writes the guidance the agent sees itself. No failure detail, command, display number, or controller identity reaches the agent. This applies to every reach and every kind of MCP caller.
4. **`open_desktop` exists only where a desktop does.** A server with no desktop service reports the tool unavailable and refuses it with `unsupported_op` before any permission prompt.
5. **Layouts name desktop tabs.** A server desktop tab is reported with kind `desktop`.

## Alternatives rejected

- **Let MCP turn the desktop on.** This would give an MCP principal a desktop operation ADR-0146 refuses, and start a whole-server session on an agent's say-so.
- **Report nothing, and let the tab show the state.** The agent could not then tell the user why the pane is not showing a desktop.
- **Have the client report the state.** The status read re-examines the host and may start the desktop, and the client could forge the answer.
- **A separate status tool.** It would disclose the state with no visible effect for the user, and it is only useful when opening the tab.
- **Keep desktop tabs on the server.** Every device would then gain a tab one agent opened on one client, contrary to ADR-0070.

## Consequences

- An agent with Full Terminal Management permission can put the shared server desktop on its client's screen without being asked. The tab is the one the user can open with one click, and it carries the shared-desktop notice.
- A tab an agent opens behaves as a hand-opened one, including taking control when nobody holds it and sizing the desktop while in front.
- A bot running in a container, which cannot reach the server's X display, now learns whether the desktop is running. This is accepted as a coarse fact about a server it is already permitted to arrange.
- Any further desktop-related MCP capability is weighed against ADR-0146 and this ADR. The default stays refusal, and anything beyond the state needs a new decision.
