## Context

`messageParts` in `packages/protocol/src/workflowTags.ts` already finds workflow tags before Markdown rendering. `AgentText` in `BotTranscript` draws those parts in both Chat and Thread. `messageWords` supplies notification, thread summary and search text. The renderer's per-server workspace inventory already publishes a terminal's visible title, icon, activity and folder for Tabs and the dashboard. `activatePanelInProject` already selects the owning folder and project before activating the tab.

## Goals / Non-Goals

- Give terminal links the density, border and hover treatment of a single-row workflow card. Fill the message content area at every pane width.
- Let a user identify and open the correct terminal from either chat surface. Keep the existing chat reading position and use normal workspace focus behavior.
- Keep scope to terminal tabs on the message's server and to terminals the reader can open through existing workspace navigation.

## Decisions

### Authoring uses a bounded text tag

A bot copies the complete `chat_reference` tag returned by `list_terminals` for a session that the caller can address and that has a terminal panel in the workspace projection. Detached sessions without panels receive no tag. The proposed format is `<terminal id="SERVER:session:N@CREATED_AT"/>`. The fields are the project-independent session handle and the persisted `terminalSessions[sessionId].createdAt` of that terminal instance. Look both up from server state. The chat runtime's help and the briefings of bots with Terminay control explain how to copy the tag into `chat_post` text alongside the bot's update, including when passing a thread ID.

Extend the existing ordered text parser and excerpt helper for bot-authored text. Recognize the strict terminal tag with the same closing-slash and closing-tag conventions as workflows, outside code. Interpret the handle with the protocol's bounded ID rules and validate the creation time as a numeric timestamp. Omit valid tags beyond the first 20. Preserve the independent workflow limit, surrounding text, code and malformed tags. Render each recognized reference as a block in message order, splitting a paragraph around the row when needed. Human messages display the syntax literally. A terminal-only excerpt says “Terminal link”. The workspace draws the row from the parsed fields outside the MDX sandbox.

### Resolve on the message's server

Resolve the exact terminal instance through the reader's authorized workspace projection. The server comes from the bot's chat context. The project-independent session handle and its original session creation time persist through a committed project move. Match both on the source server before looking up the current terminal panel. Requiring the per-instance timestamp protects durable references from the reuse of a counter-based handle on restart, as in the existing automation terminal-subject check. Join to live inventory only after the instance match. Use the same match to reject stale inventory entries during server changes or panel replacement.

A tag is a navigation hint for the reader. Any bot can quote a known tag with normal chat posting rights. The post response and subsequent chat reads expose only ordinary message data, so they provide no terminal existence or status lookup. The workspace derives the owning project and folder from the matched panel. Use button click activation, including Enter and Space, so a touch scroll can begin on the row. Resolve again against the latest projection and reuse the terminal path used by Tabs and activity rows. Reveal the project, its current or legacy folderless workspace, and the tab on the existing view or window route. Revalidate the target before deferred focus if the projection changed. Keep selection when the exact destination is unavailable.

### Match the tab's visible activity

Use the per-server inventory's gated activity and the existing tab indicator component and labels. Share presentation mapping as needed so working, done, attention, unknown and hidden states agree with the tab, including settings and approval precedence where shown on the tab. An initial inventory read shows an inert row-sized placeholder. A closed or inaccessible target becomes a quiet, non-focusable “Terminal unavailable” row of the same width, with no identity or metadata exposed in text, accessibility attributes or tooltips. A terminal with an exited shell and a tab that is still open can still be selected.

The [mockup](mockup.html) shows the card in both panes, including two tabs called Build and an unavailable reference. The actual terminal icon and full title identify the tab, with the project as secondary text on the same line. Show the activity indicator with its short status word, and use a trailing chevron for navigation. The action's accessible name names the project and full tab title. The whole face is one keyboard stop with a visible focus ring. At narrow widths and higher text zoom, give the title priority over the project label and truncate overflowing labels. Keep the icon, visible status word and chevron in the single row. Use the existing card tokens in both appearances and the shared one-line row heights for mouse and touch.

## Risks / Trade-offs

- A persisted post can outlive its terminal. Check instance identity, including after a restart or re-home, and keep unavailable rows inert.
- Activity can update often. Read the current matching inventory entry per drawn row through shared state and preserve message identity and layout. Keep status changes local to the row.
- Another connection may have an identical session handle. The row resolves only on the message's server and only from a reader-authorized projection.

## Migration Plan

Existing messages and workflow tags continue through the same text pipeline. The terminal tag and listing field are additive.

## Open Questions

Mark approved the mockup. The proposal review prompted more explicit instance identity, reader-only resolution, bounded rendering and verification tasks.
