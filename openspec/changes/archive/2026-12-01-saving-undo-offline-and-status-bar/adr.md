# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-01
- Reviewer: Claude Code
- Change: saving-undo-offline-and-status-bar

## In-Force ADR Context Reviewed

- 0156 shared UI comes from one package measured against written rules: the toast, banner, lost strip and popup used here come from that package, which gains a toast callback, a strip detail, `formatClock` and the exported popup, each shown in the kitchen sink.
- 0157 UI changes are reviewed against the rules by a read-only model: the review ran on this change.
- 0028 never poll: nothing here adds a poll. A stale list is refreshed by the reads it already makes and by Retry.
- 0153 a bot's trigger write checks that trigger's own revision: untouched; trigger deletion is not changed.

## Repository-Level ADRs Created

- 0158 Undo is a removal held in the window until its toast is gone.

## Notes

Highest number in use before this change: 0157.
