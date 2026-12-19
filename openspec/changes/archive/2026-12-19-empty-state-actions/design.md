## Context

The design system already has the shared empty state: `EmptyState` takes one sentence and one action, and phone section pages use `CompactEmpty`, which draws the same button. The pages in #1338 use them but leave out the action, or repeat one the header has. Settings opens through the workspace's existing `openSettings(categoryId)` route, which Bots and Pull requests already use from an empty page or banner.

## Goals / Non-Goals

**Goals:**
- Exactly one action on each empty page and widget named in #1338, at every width.
- Nothing on an empty Recordings page that only makes sense once there is a recording.

**Non-Goals:**
- Widgets that report there is nothing to do (Needs you, Notifications) and other widgets the issue does not name.
- The status tabs of the phone section pages.
- The Recordings window (the list beside its replay): the issue is about Home's page, and that list keeps its search and Refresh.
- New components, or changes to `EmptyState`.

## Decisions

1. **Workflows opens Settings › Workflows.** *Alternative:* open the Command bar. Rejected: it lists templates only while the active panel is a terminal ("Launching a workflow from the Command Bar"), so from Home it would open with no workflow to launch. The sentence still says where one is launched. The label follows the existing "Open Settings › Extensions".

2. **The empty state's action is outlined.** These buttons lead elsewhere; they do not create what the page lists. The Home widgets are outlined already.

3. **Bots keeps the header's New bot on a wide page.** It is the page's one primary action in its usual place ("Header actions in one order"), and Automations does the same. In a compact workspace the header's is a bare Add icon, so the named button in the empty state stays and the icon appears with the first bot.

4. **Recordings decides "empty" from the server's whole count, not from the rows.** The controls are shown when a recording is listed, a search is typed, or the last known count of every recording is above zero; otherwise they are hidden. A search that matched nothing, or one just cleared, has no rows for a moment; hiding the field then would take the focus from someone typing. Before the first answer the count is unknown, so the controls wait and "0 recordings" is not claimed. If the first read fails, the banner says so and its Try again reads again, with no empty message. Once the server has said there are none, a re-read or a failed re-read keeps the message and its action, with any banner above them. Deleting the last recording makes the page empty at once, as the count already does, with its Undo toast still offered.

5. **The server choice stays.** With two servers attached, hiding it would strand the user on the empty one.

6. **Run history opens the Automations list.** Nothing has run either because there are no automations or because none has fired; the list serves both, with New automation in its header and Run now on each.

No security or architectural boundary is crossed: the buttons call routes the renderer already has.

7. **One callback, `onOpenSettings(categoryId)`.** The window passes its existing Settings route to `HomeWorkspace`, which hands it through the recording tab's host to the timeline; the widgets and `WorkflowsHome` get theirs from the window directly, as Bots does.

## Risks / Trade-offs

- [No Refresh on an empty timeline] → it reads the server again when it returns to the screen and every 30 seconds, and the controls come back with the first recording.
- [With two servers attached, Settings opens on the server the window is working in, which may not be the one chosen in Recordings] → the Settings route takes no server, for this button or any other; Settings names the server it shows and lets the user choose another.
