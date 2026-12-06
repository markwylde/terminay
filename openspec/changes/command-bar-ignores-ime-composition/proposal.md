## Why

A user typing Japanese or Chinese into the Command Bar presses Enter to commit
the composed text. The Command Bar's keyboard listener runs the highlighted
command instead, so the search text is swallowed and the chosen action fires.
Escape during composition likewise closes the bar, and the arrow keys move the
highlight instead of the IME's candidate list. The input is unusable for anyone
whose text arrives through an IME.

## What Changes

- The Command Bar's window keydown listener ignores a key event while the
  input is composing.
- Enter during composition leaves the default action to the input, so the IME
  commits the text and the Command Bar stays open with it.
- Escape during composition does not close the Command Bar and does not close a
  layer behind it.
- Arrow keys during composition do not move the highlighted item.
- Composition keys do not reach key handlers behind the Command Bar that run
  after its listener.
- Keys that arrive when no composition is in progress keep their present
  behaviour: arrows move the highlight, Enter runs the highlighted command,
  and Escape closes the bar.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: the Command Bar's keyboard
  handling does not act during IME composition.

## Impact

- `src/workspace/CommandBar.tsx`, in `useCommandBarNavigation`.
- `scripts/command-bar-ime.test.mjs`, run by `npm run smoke`.