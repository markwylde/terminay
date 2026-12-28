## Context

`BotTriggersPanel` hides the sheet and keeps `BotTriggerEditor` mounted, keyed by trigger id. The editor copies the trigger into form state once, when it mounts.

## Goals / Non-Goals

**Goals:** reopening a sheet without unsaved edits shows the current trigger.

**Non-Goals:** merging changes made elsewhere into a draft that has unsaved edits.

## Decisions

- Unsaved edits means the form differs from the form it loaded, so typing and undoing it counts as none.
- While there are none, the editor reloads the form whenever the trigger's saved settings change (compared through `formFromTrigger` at a fixed time, so health updates do not count). This covers a change made while the sheet was closed, one the list reads after the sheet is opened, and one made while it is open.
- Alternative: unmount or remount a clean sheet on close or reopen. It cancels a running source test, and still loads stale values when the sheet is opened before the list has been read again.

No security or architectural boundary is crossed: this is renderer state only.

## Risks / Trade-offs

- A draft with unsaved edits still saves every field as it was loaded, including ones changed elsewhere since -> accepted: the issue asks for drafts to be kept.
- An untouched sheet can change while it is being read -> accepted: it shows what Save would otherwise overwrite.
