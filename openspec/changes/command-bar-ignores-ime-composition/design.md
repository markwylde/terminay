## Context

`useCommandBarNavigation` installs one capturing `keydown` listener on `window`
while the Command Bar is open. It handles Escape, both arrow keys, and Enter for
every key event it sees. Those keys are also how an input method editor commits
or cancels composed text: in Chromium the commit `keydown` carries
`isComposing`, and some engines report `keyCode` 229 instead. The listener does
not look at either, so it acts on the keys before the input can use them.

## Goals / Non-Goals

- Goal: the Command Bar leaves composition keys to the input.
- Goal: the guard covers the signals browsers actually send, so it does not
  depend on one property.
- Non-goal: changing what Enter, Escape, or the arrow keys do outside a
  composition, or handling composition in any other control.

## Decisions

- **Guard first in the listener, before any key is inspected.** A composition
  event returns without `preventDefault`, `stopImmediatePropagation`, closing,
  or selecting, whichever key it carries. The input keeps the event so the IME
  commits or cancels the text.
- **Recognise `isComposing`, a composing `nativeEvent`, and `keyCode` 229.**
  `KeyboardEvent.isComposing` is the standard signal. A synthetic event wrapped
  around a native one exposes it as `nativeEvent.isComposing`. Engines that do
  not populate `isComposing` report a composing key as `keyCode` 229. The
  listener is a DOM listener, so the first is the normal path; the other two
  are cheap defensive checks that keep the guard true on those engines.
- **No change to the rest of the handler.** The guard covers the arrow keys as
  well, because an IME uses them to move within candidate text. A user who
  wants to move the highlight commits or cancels the composition first.

## Risks / Trade-offs

- Keys are ignored for the moment a composition is open, including arrows that
  a user might have wanted for the list. That is the same moment the IME needs
  them; the alternative is stealing them from the text being composed.
- `keyCode` is deprecated. It is only read when present and only to recognise
  229, so its removal would leave the standard `isComposing` path intact.