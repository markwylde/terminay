## Context

The editor infers Repeat from the current cron expression after every edit. The cron generator correctly writes `* * * * *` for an interval of one minute, so inference switches to **Every minute** and unmounts the active number field.

## Decisions

- Keep the interval input text in the editor form. Parse whole minutes from 1 through 59 and update the cron for every valid change. The draft keeps **Every N minutes** selected when `1` produces the canonical every-minute expression.
- Hold incomplete or out-of-range text across focus changes and suppress its next-run preview. Saving with an invalid interval focuses the interval field and asks for a whole number from 1 through 59. This prevents the last valid cron, which can still appear in the raw field, from being saved for the invalid input.
- The draft lasts until another preset or the raw expression sets the schedule, even if the raw expression is equivalent. Choosing **Custom (cron)** leaves the expression alone and lets the raw field set the schedule. Switching temporarily to an event preserves the draft and lets the event be saved. A saved schedule reopens with its inferred preset.
- Keep the shared numeric Field, Choice, and layout. Retaining the selection across blur avoids moving a different control under a mouse or finger during a click. Deferring cron generation until blur would also avoid the initial collapse, but would require coordinating preview and submit with that commit.

## Risks / Trade-offs

The open editor can display **Every N minutes** with value `1` while the description reads **Every minute**. Both show the same interval. Use the description and cron expression to verify that saving uses every minute.

The selection is renderer state. The existing server-owned persistence, revision checks, and scheduling contract continue to receive a standard cron expression.
