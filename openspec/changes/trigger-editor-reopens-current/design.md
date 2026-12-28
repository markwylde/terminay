## Context

`BotTriggersPanel` hides the sheet and keeps `BotTriggerEditor` mounted, keyed by trigger id. The editor copies the trigger into form state once, when it mounts.

## Goals / Non-Goals

**Goals:** reopening a sheet without unsaved edits shows the current trigger.

**Non-Goals:** merging changes made elsewhere into a draft that has unsaved edits; updating a sheet while it is open.

## Decisions

- Unsaved edits means the form differs from the form the editor mounted with, so typing and undoing it counts as none.
- The editor keeps a panel ref up to date with that. Closing the sheet (close button, Cancel, Escape, backdrop all reach one function in the panel) unmounts it when nothing is unsaved and hides it otherwise, so a clean sheet mounts from the current trigger when opened.
- Alternative: keep it mounted and change its key on reopen. It needs a counter, and leaves a hidden sheet rendering and its source test running.

No security or architectural boundary is crossed: this is renderer state only.

## Risks / Trade-offs

- A draft with unsaved edits still saves every field as it was loaded, including ones changed elsewhere since -> accepted: the issue asks for drafts to be kept.
- A sheet opened before the list has re-read a change (under a second, ADR-0209) loads the older trigger -> accepted: a switch pressed in the table re-reads at once.
- Closing a clean sheet drops its source test and remembered-ID listing -> both are run again on request.
