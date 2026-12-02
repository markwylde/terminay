## Context

The server desktop (change `add-server-desktop`, ADR-0145, ADR-0146) is shown on a client as a desktop tab. A tab is device-local presentation kept in `src/workspace/serverDesktop/desktopTabs.ts`, keyed by server and placed in a project's folder. The server does not know it exists. Each folder's workspace (`src/App.tsx`) adds a Dockview panel (`serverDesktop` component) for every entry placed in it and filtered to the window's server. It adds the panel into the active group and brings it to the front when the folder is shown. When the panel closes, the folder removes the entry. The window holds one desktop stream, through `ServerDesktopHubProvider`, for the window's current server only, on its own full connection.

MCP view tools (ADR-0070) are applied by the agent's client. The server sends a `workspace-view.request` with an op from `WORKSPACE_VIEW_OPS` to one connection and checks the reply before the agent sees it. `open_file` is the closest analogue: the server resolves the project against the caller's reach, the client opens the tab, and the server returns only the tab id and the sanitised layout.

The standalone server composes a `ServerDesktopService`. That service remembers the status it last examined (`status` getter) and publishes changes. The embedded server composes none and never advertises `server-desktop.v1`. `ServerDesktopClient.status()` is also "check again": the server re-examines its host, and may start the desktop once setup has finished.

ADR-0146 refuses desktop operations to connections narrowed to an MCP principal, and says those refusals do not reveal the desktop's state. It also says same-account processes, including agents in terminals, can reach the display directly through X11.

## Goals / Non-Goals

**Goals:**

- An agent can open a desktop tab where it wants it in a project, and arrange it with the project's terminals.
- An agent can tell a desktop tab from other tabs in a layout.
- An agent is told when the desktop is not running, so it can tell the user rather than fail silently.

**Non-Goals:**

- Turning the desktop on, setting it up, or taking control from MCP (the issue's optional item 3). These remain desktop operations under ADR-0146.
- Giving an agent the desktop's picture or input. A bot already has its own desktop for that.
- Opening a desktop tab in Home. Home's tabs live in Home's own arrangement, and the issue's acceptance is about project panes.
- Any server-side record of desktop tabs.
- Changing how a desktop tab behaves once open. It takes control when nobody holds it and sizes the desktop while in front, exactly as a tab the user opens does.

## Decisions

### D1. A new `openDesktop` workspace view op, applied by the client

Opening a tab is presentation on one client, so it follows ADR-0070. The server resolves scope and sends `openDesktop` with `{ projectId, beside?, position, focus }`. The client then does the following:

1. It refuses `unavailable` unless the request arrived on the connection of the window's current server (D2).
2. It resolves the folder: `beside`'s folder, else the project's shown folder, by the same resolution `openHere` uses.
3. It notes the active panel of that folder and the shown project and folder.
4. It adds the entry to the desktop tab store.
5. It waits, bounded by the op's deadline, for the folder's Dockview to hold the panel. A `beside` tab is looked for in every held project when no project is named; one in a folder that is not mounted is not found. If the open then fails, the entry is removed, so the agent is never told of a failure that leaves a tab behind.
6. With `beside`, it places the panel there with the same `placeViewPanel` that `move_tab` uses.
7. With `focus`, it shows the project and folder and activates the tab. Without `focus`, it reactivates the panel noted in step 3, and the panel that was in front of `beside`'s pane, so no pane changes what it shows.

The folder's mounting effect activates a newly added panel only when the folder is shown. A `focus: false` open into a shown folder is therefore undone in step 7.

*Alternative:* have the server open the tab with a workspace command. Rejected: desktop tabs are deliberately not server state, and every other device would then gain the tab.

*Alternative:* open the tab, then have the server send a second `place` request. Rejected: two round trips and a window in which the tab is in the wrong pane.

### D2. Only the connection of the window's current server opens a tab

`useWorkspaceViewController` serves every connection the window holds against one window model. A folder mounts only entries whose server id is the window's current server, and only that server has a desktop hub. The controller passes the serving connection's server id to the op. The window refuses `unavailable` (mapped to `renderer_unavailable`) when it is not the current server, rather than adding an entry that never mounts. The entry uses the same server id the folder filter reads.

### D3. The state and the availability come from the server's own desktop service

The adapter is given `desktop: () => ServerDesktopStatus | undefined | null` from the composition's desktop service. It returns `null` where no service is composed, and otherwise the service's last examined status (`undefined` before any examination).

- **Availability:** `null` makes `open_desktop` unavailable. The dispatcher reports it unavailable in `get_mcp_capabilities` and refuses a call with `unsupported_op` before the permission policy, as other host-bound tools do. No prompt is shown, and no client is asked.
- **State:** the adapter reduces the status to its `state` and maps `undefined` to `unknown`. It writes the guidance sentence for each non-ready state itself. The client's reply carries no state, and the adapter ignores one if present.

This reads no new fact from the host, and never calls `status()`, so it cannot re-examine the host or start the desktop. It is also authoritative: the client cannot forge it.

*Alternative:* have the client read the state on its own connection. Rejected: `status()` is "check again" and may start the desktop, the client could forge the answer, and it adds a round trip.

*Alternative:* a dedicated `get_desktop_status` tool. Rejected: it would disclose the state with no visible effect for the user, and it is only useful when opening the tab.

### D4. The disclosure, and ADR-0146

The agent receives one fact, the coarse state, that ADR-0146 decision 2 keeps from MCP principals. This holds for every reach, including project reach, and for bots in containers, which cannot reach the server's X display. It is justified because the agent can only use the tab by showing it to the user, and the user sees the same state in the tab at once. The state carries no picture, controller, failure detail or command. The new ADR-0161 records this as superseding ADR-0146 decision 2 in that part only. Every other decision of ADR-0146 stays in force: MCP principals still get no desktop operation.

### D5. `desktop` is a tab kind

`panelFacts` reports a panel whose component is `serverDesktop` as kind `desktop`, and the adapter's `TAB_KINDS` accepts it. A desktop tab carries no session id, so it is never mistaken for a terminal, and its id (`server-desktop-…`) passes the adapter's id pattern. `focus_tab`, `move_tab`, `resize_pane`, `arrange_tabs` and `close_tab` already locate any client tab by id inside the caller's reachable projects, so they work on it unchanged.

### D6. Permission group, reach and bot log

`open_desktop` is a view tool like `open_file`. It joins Full Terminal Management, needs `write` scope, is offered only when a view adapter is bound and the server has a desktop, and is recorded in a bot's message log with the tabs/folders/files tools. Workspace reach may name any project; project reach opens only in its own project. It defaults to `focus: true`, because showing the desktop is its purpose (ADR-0103), as `open_file` shows its file.

### Boundaries crossed

- **MCP to client (ADR-0070):** the reply is untrusted. The adapter accepts a tab id matching the id pattern, and the layout through `describeLayout`. Nothing about the desktop is taken from the client.
- **Server desktop authority (ADR-0146, superseded in part by ADR-0161):** the MCP principal gets no desktop operation. The client's own connection opens the stream, as it does when the user clicks Open in tab. The one new disclosure is the coarse state in D3/D4.
- **Project boundary:** the project and `beside` are resolved against the caller's reach before the client is asked. A desktop tab is shared across projects by nature (ADR-0146 point 4), and the tab says so.

## Risks / Trade-offs

- [An agent can put a desktop view in front of the user unasked] → This is the tool's stated purpose (ADR-0103). It needs Full Terminal Management permission, and the agent sees nothing on the desktop.
- [The opened tab acts as a hand-opened one: it takes control when nobody holds it, and a small pane in front sizes the desktop for every viewer] → This is accepted, and the same as the user opening it there. Making agent-opened tabs differ would add a second kind of tab, which this change does not do.
- [The last examined state can be stale, or `unknown` before any client has looked] → Any window showing Show Desktop examines it on connect. The tab shows the live state, and the note tells the agent to rely on the tab.
- [Four unarchived changes also modify the `mcp-permissions` group list and others the bot log list; `server-desktop` is not yet a main spec] → The deltas are written against the main specs. This change must archive after `add-server-desktop`, and whichever change archives later keeps every addition. See task 5.2.

## Open Questions

None.
