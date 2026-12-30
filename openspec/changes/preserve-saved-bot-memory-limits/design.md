## Context

The Environment form builds a text draft from server settings and compares the parsed draft with the saved limits. Formatting memory to one decimal place makes these values differ on load. A CPU or process limit edit can also write that rounded memory value because a save carries all three limits.

## Goals

Keep the saved byte count through loading, parsing and submitting the form. Preserve the existing autosave triggers, validation, and revision checks.

## Decisions

Use a decimal GiB value in the existing editable field. Try formatting the value with increasing precision and use the first text that parses as the saved byte count. This keeps familiar entries such as 0.3 concise when they already round to the right byte count. Ten decimal places in GiB are finer than one byte. The unrounded numeric GiB text provides a fallback and round-trips exactly for safe integer byte counts.

Comparing the displayed text before scheduling a save could suppress writes on load, but saving another limit would still need to distinguish edited memory from a rounded display value. A round trip through the existing parser preserves the byte count for both paths.

## Risks and trade-offs

Some saved byte counts need additional decimal digits in GiB. The existing decimal input can display them.

## Migration plan

Deploy with the renderer bundle. Existing byte counts are read as stored.

## Open questions

None.
