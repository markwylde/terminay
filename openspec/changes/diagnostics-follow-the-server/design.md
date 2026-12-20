## Context

The report: after an upgrade the framed session was drawn 124pt down an iPhone screen (twice its 62pt status bar) and taps did nothing. Two causes fit. The manager copies `visualViewport.offsetTop` into the frame's `top`, and iOS can leave that value stale. Or WebKit drew the frame away from where it hit-tests it, in which case every reported number looks normal. Only evidence from the device separates them.

## Goals / Non-Goals

**Goals:** one understandable switch; evidence from phones; no cost and no data while off.

**Non-Goals:** uploading anything; viewing or exporting the log from Settings; reporting from Desktop windows, which already have their own evidence; proving or curing a WebKit hit-testing fault.

## Decisions

1. **The switch is a server setting, `diagnostics.enabled`, off by default.** It crosses no new boundary: changing it needs the authority any server setting needs. It is not added to the MCP-reachable settings, so an agent cannot start collection.
2. **Desktop follows its windows' servers.** Desktop main does not parse the protocol (ADR-0047), so each workspace window tells main one boolean: whether any server it is connected to has diagnostics on. Main reads Local's setting directly. The collector runs while any of these is true. A window's report is dropped when the window closes, navigates or its renderer goes. *Boundary:* a remote server can therefore cause local CPU sampling and traces on this Mac. The owner accepted this on 2026-12-20. It can start or stop collection only; it never receives the output, and the host action carries no path, name or content.
3. **Records go to one log per server.** A standalone server writes to `diagnostics/` in its data folder: user-only files, bounded by size, removed after 24 hours as it writes, when the switch changes and at start. Local writes through Desktop's existing application log, so rotation, the 24 hours and Clear already cover it.
4. **Reports are a closed shape, validated at the server.** `server-diagnostics.report` accepts numbers, booleans and fixed enum values only; unknown fields are dropped and free text is impossible. The server ignores reports while the switch is off, whatever the client believes, and bounds records per connection per minute, logging how many it dropped. *Boundary:* clients are untrusted.
5. **A tap is recorded unless it could give away typing.** Taps on text fields, on-screen keys and a server desktop are not reported. Focus alone does not suppress a tap: a terminal usually holds focus, and the reported fault would have gone unrecorded. A tap records its position and whether it landed on a control, never which one.
6. **Events, not a timer (ADR-0028).** Clients report on viewport resize and scroll, window resize, orientation, page show, visibility, focus changes, reconnects and taps, joined to one report per frame. The server measures itself when diagnostics start and when a client connects or leaves, at most once a minute. No poll is introduced and none is approved here. The Desktop collector's existing interval is unchanged.
7. **The manager's geometry is sent only when asked.** The session sends `shell.diagnostics` with a boolean; the manager then answers with `shell.layout`: its viewport, scroll, frame rectangle, measured inset and taps that reached its own document. A tap on the drawn session that arrives at the manager is the evidence for a hit-testing fault. *Boundary:* the messages go between the two pinned origins already used, and carry only bounded numbers.
8. **The visual viewport is followed only while text is being edited.** The session tells the manager `shell.editing`. Otherwise the manager fills its page with plain CSS and uses none of the browser's visual viewport figures, since height can be as stale as offset. Focus given by script brings up no keyboard, so a session counts as editing only after the user has touched it, and every newly loaded session starts as not editing. A focused nested frame counts as editing. On blur the manager waits for the next viewport event, or briefly if none comes, so the frame does not jump while the keyboard closes. Until a session has sent `shell.editing` the manager behaves as before.
9. **No repeated layout check is added.** With the frame placed by CSS there is no copied number to go stale, a check cannot see a drawing fault that reports normal numbers, and it would be a poll.

## Risks / Trade-offs

- Filling the page while iOS really is panned would hide the frame's top edge. It is limited to when nothing is being edited, and the log will show it.
- The cause on the device is still unproven; the fix addresses the stale offset only.
- A short gap between measurements cannot be guaranteed: an idle server with steady clients logs little.

## Migration

Desktop's stored preference is deleted, not carried over: agreeing to log this computer was not agreeing to take reports from phones. A window showing an older server's workspace may still send the earlier host action, which is read as that window's report.
