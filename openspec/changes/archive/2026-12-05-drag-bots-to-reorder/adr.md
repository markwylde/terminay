# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (Opus 5.5)
- Change: drag-bots-to-reorder

## In-Force ADR Context Reviewed

- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - `bots.json` keeps its durable replace and recovery; the `ordered` marker is validated with the rest of the file
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - loading an unmarked file sorts it without treating it as corrupt or rewriting it
- openspec/adr/0153-a-bots-trigger-write-checks-that-triggers-own-revision.md - the store revision advances with bookkeeping; rule 4 is superseded in part for `bots.reorder`
- openspec/adr/0028-no-polling-without-owner-approval.md - clients learn of a reorder from an event, not by polling

## Repository-Level ADRs Created

- openspec/adr/0181-a-servers-bot-order-is-its-store-order-and-a-reorder-names-every-bot.md - store array order is the bot order; reorder sends the full set with no revision check; own `bots.reordered` event and `bots.order.v1` capability; supersedes ADR-0153 rule 4 for this command

## Notes

None.
