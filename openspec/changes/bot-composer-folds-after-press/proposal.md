## Why

In a bot's chat, an empty message box opens to three lines with its controls while it is focused, and folds back to one line when focus leaves it (issue #1091). Pressing something above it, such as a thread's "5 replies" bar, takes focus from it on the way down; the box folds before the press is released, the transcript above it slides down by the height it gave back, and the release lands on something else. The browser then sends the click to whatever holds both points, not the bar, so the thread does not open and the user has to click again.

Technically, the composer's blur handler folds it in the next task, which runs between `pointerdown` and `pointerup`.

## What Changes

- An open, empty bot chat composer that loses focus to a pointer press waits for that press to end (release, cancel, or the window losing focus) before it folds. Focus leaving by keyboard folds it as before.
- The same holds for a thread panel's reply box, since both use one composer, so every control around either box — reply bars, message actions, bookmarks, links, the thread panel's own controls — receives the click it was pressed on.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds "A press beside an open bot chat composer clicks what it started on", alongside the unchanged "Bot chat composers fold until focused".

## Impact

- `src/workspace/bots/useAfterPress.ts` (new) — defers work until the press that started in the current task has ended.
- `src/workspace/bots/BotComposer.tsx` — the blur handler folds through `useAfterPress`.
- `scripts/bots-ui.test.mjs` — browser component tests press a reply bar and a thread reply with a held press while a composer is open, end a press by cancel, a buttonless move or the window's blur (not another pointer's release or an element's blur), and Tab away.
- `e2e/bots.spec.ts` — the @mention case opens its thread with a held press while the composer is still open from sending, and checks the composer folds; a smoke check in the packaged app, since that short chat does not overflow.
