## Context

The preview uses `matchesDay`. A leading star in either day field selects AND, otherwise the two fields use OR. A field's `all` flag describes its values independently of that choice. The description and preset currently inspect the fields separately. The editor rebuilds cron from the selected preset on a time edit, so a wrong preset silently changes dates.

## Goals / Non-Goals

Make both helpers agree with the preview and preserve dates when editing the time. Keep expression parsing, occurrence search, storage and editor controls unchanged. This crosses no privilege boundary. The server still owns schedules, catch-up and run control (ADR-0187 and ADR-0207).

## Decisions

- Share the day combination rule inside `@terminay/cron`. Apply it to individual field matches for a date and to both `all` flags to detect unrestricted days across the full field ranges (1–31 and 0–6). No calculation of individual month lengths is needed. Testing literal ranges would miss lists and weekday aliases. Sampling a few upcoming runs cannot prove equivalence.
- Omit redundant day restrictions in descriptions and use the existing unrestricted-day preset selection for all time patterns. Keep the month check independent. Only consider weekly and weekday presets when the day of month covers all dates and the effective weekday set is narrower. For both reported schedules a daily preset preserves every date and keeps the time editable.
- Leave the parsed fields intact. Replacing a full range with a wildcard during parsing would change the scheduler's choice of AND or OR.

## Risks / Trade-offs

- A leading star can be part of a step. Test both full and restricted steps alongside explicit full ranges.
- A full day field can coexist with a limited month or time. Check that the month still appears in the description, that the schedule stays custom when needed and that both time edits retain the weekend in the five-run preview.
