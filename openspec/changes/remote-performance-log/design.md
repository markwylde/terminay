## Context

The Performance Log is a native auxiliary route (`/?auxiliary=performance-log`) on the workspace bundle. Help → Performance log sends `open-performance-log` to the focused window, which opens the route in that window's own profile. Its content comes from `diagnostics.performance-snapshot.read`, a Desktop host action that Desktop main answers only for the embedded Local profile (`electron/main.ts`), so a remote-profile window lands on the Local-only empty state shown in issue #1191.

A window presents exactly one server, and each server owns its own workspace and terminals (ADR-0047). Desktop main's snapshot is Local-profile data: Desktop's processes and the Local server's terminals. Desktop main must keep refusing it to a window bound to another server; that refusal is the project/window boundary, not an oversight. The data a remote user wants is about the remote machine anyway, and only that server can measure it.

The per-terminal sampler (`electron/diagnostics/terminalResources.ts`) is plain Node: it walks a shell pid's descendants with `ps` / `/proc` and never reads titles, arguments, working directories or environment. `server-core`'s terminal service already knows each session's pid.

ADR-0028 forbids a timer that re-reads external state without the owner's explicit, recorded approval, and says unobservable state is read on demand. Process CPU and memory raise no events.

On macOS every native auxiliary window is created with `titleBarStyle: 'hidden'` and `trafficLightPosition {14, 12}`. The renderer stamps `data-native-titlebar="mac"` on `.connected-web-native-auxiliary` (cleared in full screen) and sets `--settings-chrome-top: 28px`. Only `settings.css` reads that variable; the Performance Log's design-system `PageHeader` (`.tds-hd`) ignores it, so its title starts at y≈12, under the traffic lights, and nothing in the window is a drag region. Linux auxiliary windows have a native frame and no stamp; Windows uses a title-bar overlay only for project windows (`usesOverlayTitlebar = win32 && !isAuxiliary`), so auxiliary windows there have a frame and no stamp either.

## Goals / Non-Goals

**Goals:**
- A remote server's Performance Log shows that server's process and per-terminal usage.
- Desktop main's Local-only snapshot boundary is unchanged.
- No new timer anywhere.
- The macOS header clears the traffic lights and drags the window; Linux and Windows are unchanged.

**Non-Goals:**
- A startup timeline for a remote server (the standalone server has no equivalent phases).
- Live sparklines for a remote server (they need sampling on a timer; see Decision 3).
- Showing Desktop's own Electron processes in a remote window.
- Changing the Local Performance Log's content.

## Decisions

1. **The server measures itself, on request, over the protocol.** New capability `server-performance.v1` with one read-scoped query `server-performance.snapshot`, defined in `packages/protocol/src/serverPerformance.ts` and served by `packages/server-core/src/serverPerformance/` registered in `composition.ts` beside host stats. *Alternative:* have Desktop main proxy a remote measurement into its host snapshot. Rejected: Desktop is a protocol-blind shell (ADR-0047) and the remote server is the only party that can read its own process table. *Boundary:* the server's protocol authorization; the query needs `read` scope, the same scope that already lists sessions and their projects.

2. **One terminal sampler, moved into `server-core`.** `terminalResources.ts` moves to `packages/server-core/src/serverPerformance/terminalResources.ts`; Electron main imports it by relative source path, as it already does for other `server-core` modules. Both callers keep the existing guarantees: one deadline per read, unavailable outcomes instead of substituted values, no titles/arguments/cwd/env. *Boundary:* the terminal-session boundary; the sampler reads only pids the terminal service already owns.

3. **On demand, not sampled (ADR-0028 decision 4).** The server keeps no timer. A query reads the process table, measures the server process over one bounded window (500 ms: a `process.cpuUsage` delta and a `monitorEventLoopDelay` histogram enabled for that window only, behind an unref'd one-shot deadline), then reads the process table again. The Linux reader computes CPU from tick deltas against its previous read and reports 0 for a pid it has not seen, so reading at both ends of the window makes terminal CPU and disk rates describe the window itself, including on the first request. CPU percent is of one CPU, as `ps` reports it. Concurrent queries share the in-flight promise. The window requests once on open and again on **Refresh**; it never re-requests on a timer. The window times that label from when it received the answer, not from the server's `at`, so clock skew between machines cannot show a fresh value as old. A 15 s re-render keeps the label honest; it reads no external state, so it is not a poll (ADR-0028 decision 3). *Alternative:* a watch/event stream like host stats with a 1–2 s interval. Rejected for this change: it is a new poll that needs the owner's approval under ADR-0028, and the issue asks for availability, not live charts. *Boundary:* ADR-0028's polling rule.

4. **Bounded and filtered like every session listing.** At most `SERVER_PERFORMANCE_MAX_SESSIONS` (200) rows, so the JSON stays under the 64 KB header limit for a client without body-carried results (ADR-0179), with an `omitted` count. One measurement covers every terminal; each request is then projected for its connection before the cap: a credential bound to a project or session sees only what `terminal.list` would give it, and a connection without `automations.v1` never sees automation-space sessions (ADR-0030). Filtering before the cap keeps hidden terminals from taking rows or showing in `omitted`; `automationSpaceVisibility.ts`'s result filter stays as a second guard. *Boundary:* the project/session claim boundary and the automation-space isolation boundary.

5. **The window chooses its source by what the connection negotiated.** `server-performance.v1` is a `FEATURE_CAPABILITIES` entry and an optional client capability, so an older server reads as degraded for this one feature, like host stats. `PerformanceLogWindow` takes the window's own server client (`terminalClientContext.applicationClient`, never another connected server). It first asks the host bridge; when the host declines (a browser host, or Desktop refusing a remote profile) it waits for the connection to negotiate, then queries the snapshot if the capability is there and says the server does not report performance if not. A failed first measurement shows an empty state, with **Refresh** in the header as the one way to try again; a failed Refresh keeps the earlier values and says how old they are (design-system rules 43 and 44). The renderer validates the answer with the protocol's `parseServerPerformanceSnapshot`. *Boundary:* the project/window boundary; a remote window never receives Desktop-local data.

6. **The macOS band is the native auxiliary root's, not Settings'.** `connectedRendererWorkspace.css` gives `.perf-window .tds-hd` under `[data-native-titlebar]` a content-box top padding of `var(--settings-chrome-top)` and `-webkit-app-region: drag`, with its buttons, links and inputs `no-drag`, as `settings.css` does for its headers. With no stamp (Linux, Windows framed auxiliaries, macOS full screen) the rule does not apply, so those layouts are unchanged. *Alternative:* add a band prop to the design-system `PageHeader`. Rejected: the band is a host-chrome concern owned by the native auxiliary root, and the design-system header is shared with in-page windows and phone pages that must never reserve it. *Boundary:* none crossed; presentation only.

## Risks / Trade-offs

- [Remote values are a point in time] → The window shows when they were measured and a Refresh action; the help line says values are measured on request.
- [A 500 ms measurement window on every Refresh] → Bounded, read-scoped, coalesced across clients, and only on explicit request; no background cost when nobody asks.
- [Large servers with many sessions] → The session list is capped at 200 with an omitted count, and each process-table read has one deadline.
- [A shutdown during a measurement] → The measurement's timer is unref'd and lasts at most about a second; the histogram is disabled in a `finally`.
- [Moving the sampler could change Local behaviour] → It is a move with an unchanged API; the existing Local E2E and the moved unit tests keep running.

## Migration Plan

Additive protocol capability; older clients ignore it and older servers answer "unknown operation", which the window reports. No data migration. Rollback is a revert.

## Open Questions

- Should a remote Performance Log later get live samples through an owner-approved poll (ADR-0028)? Not decided here.
