## Context

`useCommandBarNavigation` installs one capturing `keydown` listener on `window`
while the Command Bar is open. It handles Escape, both arrow keys, and Enter for
every key event it sees. Those keys are also how an input method editor commits
or cancels composed text and moves within it: in Chromium the composition
`keydown` carries `isComposing`, and some engines report `keyCode` 229 instead.
The listener does not look at either, so it acts on the keys before the input
can use them.

Layers behind the bar also listen for keys: an in-page dialog handles Escape in
the bubble phase, and a drawer handles it in the capture phase. The Command Bar
normally consumes Escape so those layers stay as they are.

## Goals / Non-Goals

- Goal: the Command Bar leaves composition keys to the input.
- Goal: a composition key does not reach layers behind the Command Bar that
  would otherwise run after its listener.
- Goal: the guard covers the signals a native DOM event actually carries.
- Non-goal: changing what Enter, Escape, or the arrow keys do outside a
  composition, or handling composition in any other control.

## Decisions

- **Guard first in the listener, before any key is inspected.** A composition
  event returns before closing, selecting, or moving the highlight, whichever
  key it carries.
- **Stop propagation, not the default action.** A composition key calls
  `stopImmediatePropagation` so the in-page dialog, the drawer, and any other
  handler behind the bar do not see it. It does not call `preventDefault`, so
  the browser and the input method editor still commit or cancel the
  composition. The Command Bar's input has no keydown handler that would be
  lost by stopping propagation.
- **Recognise `isComposing` and `keyCode` 229 only.** This is a native DOM
  listener, so the standard `KeyboardEvent.isComposing` is the normal signal;
  there is no React synthetic event whose `nativeEvent` could carry it. Engines
  that do not populate `isComposing` report a composing key as `keyCode` 229.
  The guard is unusual: it is what lets an input method editor use the bar.
- **The bar stops handlers that run after it, not before it.**
  `stopImmediatePropagation` affects listeners later in the dispatch order. A
  window capture listener registered before the bar runs first, and this change
  does not reorder it. Today opening the bar closes the compact drawers, so no
  such layer sits under it; the non-composition Escape path has the same
  limit. The in-page dialog's bubble listener and other handlers that run after
  the bar's capture listener are covered.
- **Guard every key, including the arrows.** An IME uses ArrowUp and ArrowDown
  within candidate text as well. A user who wants to move the highlight commits
  or cancels the composition first.
- **Place the contract in `settings-shortcuts-and-desktop-integration`.** That
  capability owns the Command Bar's contents, opening, and reach.
  `terminal-workspace` only owns Command Bar terminal targeting.

## Boundaries

The change is renderer-only keyboard handling for the Command Bar. It crosses
no Electron privilege, project/window, terminal-session, server, or network
boundary.

## Risks / Trade-offs

- Keys are ignored for the moment a composition is open, including arrows that
  a user might have wanted for the list. That is the same moment the IME needs
  them; the alternative is stealing them from the text being composed.
- `keyCode` is deprecated. It is only read when present and only to recognise
  229, so its removal would leave the standard `isComposing` path intact.
- The regression test drives the exported hook through React's client
  dispatcher, recording effects instead of mounting a DOM. React does not
  promise that internal surface, so a React upgrade can break the test loudly.
  A browser fixture would be a stronger real-DOM check, but the fast CI gate
  does not install a browser; the test asserts that the hook registered a
  capture-phase `keydown` listener so a silent miss is not possible.