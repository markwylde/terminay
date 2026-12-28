## Context

Every runtime tool answer is refused above 8 KiB. A trigger's condition can hold
a 32 KiB command, an 8 KiB URL, 32 headers of 8 KiB, and several 1-4 KiB texts.
`summary()` returned all of it in list, detail and write answers.

## Goals / Non-Goals

**Goals:** every stored trigger can be listed, read in full, and written by its
own bot.

**Non-Goals:** changing size limits, storage, the UI, or what the inspection
tools show (they already withhold conditions).

## Decisions

- **Cut in the summary, not in the store.** Text fields over 1 KiB are cut on a
  UTF-8 boundary and gain a `<field>Bytes` sibling; `headers` over the limit is
  left out with `headersBytes`. The limit drops (256, 64, 16) until the summary's
  JSON is at most 4 KiB, which leaves room for a list page and a prompt slice.
  `name` (at most 256 bytes), IDs and keywords are never cut. Short triggers read as before.
- **`triggers_get` takes `part`** (`prompt` by default, `condition`, `gate`, `status`) and
  slices it with the existing `sliceText`. The condition is its JSON. Separate
  cursor kinds stop a cursor crossing parts; the content hash still covers the
  uncut definition. Alternative: an `offset` on each field — more surface for
  the same result.
- **A cut condition cannot be written back by accident.** `draft.condition`
  refuses unknown fields such as `commandBytes`, and the tool descriptions say to
  read the whole part first.
- **`pageRecords` substitutes `{ id, omitted: true, bytes }`** for any row
  that no page can hold. The next cursor is computed from the source row, so it moves
  on. No bot authority boundary changes: the same rows, scoped the same way.

- **The cursor hash covers `triggerSubstance`**, the uncut definition without
  scheduler bookkeeping, so health changes do not invalidate a read.
- **A run's firing is bounded by the same cut**, since its reason may be 1 KiB
  of escaped text.
- **Authority.** All of this shapes answers about the caller's own triggers;
  no scope changes. The omitted-row placeholder carries only the ID and size of
  an already allowlisted, redacted row, so inspection lists (ADR-0138) disclose
  nothing new.

## Risks / Trade-offs

- [A bot copies a cut gate or command into an update without the byte count] →
  the descriptions say to read cut text and left-out headers in full before
  repeating them.
- [`triggers_get` repeats the summary on every slice, so a 32 KiB command takes
  about a dozen calls] → accepted: one answer shape for every part.
