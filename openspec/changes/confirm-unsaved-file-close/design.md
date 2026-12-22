## Context

Text and HEX drafts live in the renderer until saved. `requestClosePanel` flushes only the autosaving Document view; `closeProject` asks only about busy terminals.

## Goals / Non-Goals

**Goals:** no user-initiated tab or project close drops unsaved file edits unasked.

**Non-Goals:** window close, app quit, reload and server switch; closes made by another client, which have nobody at this screen to ask.

## Decisions

- Each file panel's close registration also reports `isDirty()`, read from the draft and the large-file ranged edits, so the answer is current straight after a save. The tab's dirty parameter lags by a render.
- An agent's `close_tab` goes through the same path, so it shows the question, as `mcp-workspace-view` requires (the client's close protection).
- Project close and folder delete gather dirty panels from every folder workspace of the project, across the boundary between `App` and each workspace.
- The check sits in `requestClosePanel`, which every tab close reaches. A folder delete asks once for all the files it will close, before moving or closing anything.
- Project close asks before the running-terminal question; Discard drops nothing until the project really closes.
- The shared confirmation gains an optional second answer. Alternative: a dialog of the app's own, rejected because product screens ask only through the shared one.

No security boundary is crossed: saving uses the panel's existing save path.

## Risks / Trade-offs

- [Edits typed during the save] → the panel is checked again and stays open.
