## Context

`src/App.tsx` adds a `document` `copy` listener for the project on screen, which
dispatches `terminay-copy-terminal` to the active terminal. It exists for copies
that do not reach xterm's own handling, such as a menu Copy while focus is not on
an editable element. xterm keeps its selection after losing focus, and the
terminal's asynchronous clipboard write lands after the browser's.

## Decisions

The listener asks a pure predicate,
`isTerminalCopySource(target, selection, sessionId)`, before dispatching. "The
terminal" below is the `.xterm` of the active session's panel; other xterm views
(another split, recordings, settings preview) are not it.

1. A `target` inside the terminal is the terminal. This comes first because xterm
   takes keyboard input through a hidden textarea.
2. Otherwise a target that is inside an input, textarea, select or another
   `.xterm`, or is `isContentEditable`, is not.
3. Otherwise a non-collapsed document selection with either end outside the
   terminal is not. Selection ends are usually text nodes, resolved to their
   parent element.
4. Otherwise it is: nothing else is being copied, so a terminal selection is what
   the user means (for example Edit > Copy after clicking a tab).

With no active terminal the listener does nothing: the copy is already the
browser's own, and `execCommand('copy')` from inside a `copy` listener is a
no-op.

The alternative, having each editor stop propagation of `copy`, would have to be
repeated for every present and future input.

No security or architectural boundary is crossed: the change is renderer-only and
narrows when the renderer writes to the clipboard.

## Risks

- A surface that draws its own selection without a form control or
  `contenteditable` (Monaco's `EditContext`, a noVNC canvas) is not recognised.
  These are panels of their own: when one is active there is no active terminal.
