## Why

A user typing Japanese or Chinese into the Command Bar presses Enter to commit
the composed text. The Command Bar's keyboard listener runs the highlighted
command instead, so the search text is swallowed and the chosen action fires.
Escape during composition likewise closes the bar. The input is unusable for
anyone whose text arrives through an IME.

## What Changes

- The Command Bar's window keydown listener ignores a key event while the
  input is composing.
- Enter during composition leaves the event to the input, so the composition
  commits and the Command Bar stays open with the committed text.
- Escape during composition does not close the Command Bar.
- Keys that arrive when no composition is in progress keep their present
  behaviour: arrows move the highlight, Enter runs the highlighted command,
  and Escape closes the bar.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: the Command Bar's Enter and Escape handling does not act
  during IME composition.

## Impact

- `src/workspace/CommandBar.tsx`, in `useCommandBarNavigation`.
- `scripts/command-bar-ime.test.mjs`, run by `npm run smoke`.