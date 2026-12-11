## Context

`useWorkspaceViewController` subscribes to `workspace-view.request` on every connection the window holds: the connection to the server it shows, plus attached servers that Home uses for their automations and bots. Each request is tagged with its source `serverId` and handed to `applyViewRequest`. The window's projects, folders and Dockview panes all belong to the server it shows (`currentServerId`). ADR-0047 binds a window to one server. The renderer still holds attached connections for Home, so this change enforces the presentation half of that decision: requests on an attached connection never reach the shown server's workspace. The server checks scope before relaying (ADR-0070), but against its own projects. Server B cannot know the panes it reaches in this window are server A's. Only `openDesktop` compared the source with `currentServerId` (ADR-0161).

Boundary crossed: the one-window-one-server boundary on the renderer side of the view relay. A connection to server B must never read or change server A's workspace. The one thing it may do to this window is bring Home to the front.

## Goals / Non-Goals

**Goals:**
- Refuse every view op from a server other than the shown one, before any read, wait or side effect.
- Keep `showHome` served from any connection.

**Non-Goals:**
- Changing which connections the window subscribes on, the relay protocol, or server-side scope checks.
- Changing which window a trigger-run bot's requests are routed to (ADR-0102's latest attached connection).

## Decisions

1. **One gate at the top of `applyViewRequest`, an allow-list of one op: `showHome`.** When the source differs from `window.currentServerId()`, every other op throws `WorkspaceViewRefusal('unavailable', …)`, the class whose code reaches the wire. An allow-list fails closed: a view op added later is refused from other servers until someone decides otherwise. Alternative considered: per-op checks, like `openDesktop`'s. Rejected because per-op checks were exactly what was missed here.
2. **`presentView` is refused from other servers.** The issue suggested allowing it, but on Desktop it asks Electron to present a window under this window's own profile (`route.present`). That is server A, so B's view id would open a window bound to A. In a browser it looks the id up in A's snapshot. The refusal still lets `open_workspace_window` report `presented: false` with the reason (ADR-0072).
3. **`showHome` stays served.** It reads nothing and returns only the section shown. The cost is that an agent on B can bring this window's Home to the front, including through `focus_project` with B's automation space handle. That changes this device's view, not A's workspace.
4. **A window with no current server refuses every request but `showHome`.** `currentServerId()` is undefined while the window's own server is not connected. No source matches, so the gate refuses everything that reads or changes a workspace.
5. **The check holds for the whole request.** A request may wait up to 9 seconds for the window to render, and the user can switch the window to another server meanwhile. Project ids can repeat across servers. The hook hands `applyViewRequest` a window whose `currentServerId` reads the latest render, because one render's closure keeps answering with that render's server. Every wait refuses once the window stops showing the server that asked, and so does the step after an await that is not a wait: `closeTab`'s close, which may ask the user to confirm, and `openFile`'s open.
6. **`source` is required.** `applyViewRequest` takes the source as a required argument, so no caller can skip the gate by leaving it out.
7. **Keep subscribing on every connection.** If the window stopped attaching on attached connections, server B would no longer receive `showHome`. And once a connection attaches, there is no detach, so a later stop would leave B's requests to time out. A prompt refusal with a reason is the better answer.

## Risks / Trade-offs

- [An agent on an attached server that used to act on the shown workspace now gets refusals] → That behaviour was the bug. The message says the window shows another server.
- [The source is the `serverId` a server declares in its hello, so an attached server that declares the shown server's id passes the gate] → The window already keys desktop tabs and other per-server state on that id. Telling connections apart by the connection itself is a wider change, out of scope here.
- [A trigger-run bot on B may be routed to a window showing A, if that window attached to B last (ADR-0102)] → Before this change that window acted on A's workspace. Now it refuses. Routing to a window that shows B is out of scope.
