## Context

`BotComposer` folds when focus leaves its form for anything outside it. Moves within the form are filtered by `relatedTarget`; the fold itself waits a task so `document.activeElement` has settled (a window blur keeps the textarea active and does not fold). Blur happens inside `mousedown`'s default action. A real press is held for tens to hundreds of milliseconds, so the fold, and the layout shift it causes in the transcript above (which keeps its bottom anchored), lands while the pointer is still down. `click` is dispatched to the nearest common ancestor of the `pointerdown` and `pointerup` targets, so the control the user pressed never gets it.

## Goals / Non-Goals

**Goals:** a press that starts on a control clicks that control, however long it is held; the composer still folds once the press ends.

**Non-Goals:** changing when or how much the composer grows; changing keyboard focus behaviour; changing the transcript's bottom anchoring.

## Decisions

1. **Defer the fold until the press ends, rather than keep the composer open on `pointerdown`.** The common pattern for "blur collapses a field" is to let the in-flight press finish first. Alternatives considered:
   - `preventDefault` on `pointerdown` outside the composer to keep focus: breaks focusing other inputs and text selection.
   - Reserving the open height while folded: wastes space the fold exists to give back.
   - Folding without layout shift (overlaying the transcript): a larger visual change than the issue asks for.
2. **Track presses with capture-phase listeners on the composer's window.** While a composer is mounted it tracks the set of pressed `pointerId`s: added on `pointerdown`, removed on that pointer's `pointerup` or `pointercancel`, and cleared on the window's own `blur`, `dragend` or `contextmenu`, or a `pointermove` with no buttons held. These run before any element handler or the focus change. Element `blur` events also reach a capturing window listener, so only a `blur` whose target is the window ends a press. A set, not a flag, keeps a second finger lifting from ending the first finger's press. After the press ends, the fold still waits one task, so the `click` from that same release is dispatched first.
3. **A lost release does not strand the box open.** Cancellation, the window losing focus, a native drag ending, a context menu, or the next pointer movement with nothing pressed all end the press. A deferred fold is cancelled when the composer unmounts.
4. **Presses inside frames are out of reach.** A press inside a frame (such as the bot banner) never reaches the parent window, so the composer folds at once as before; the banner sits above the chat, so that fold moves nothing under such a press.

## Boundaries

Renderer-only, inside the bot chat composer. No preload, IPC, server, or project/window boundary is crossed.

## Risks / Trade-offs

- [The composer stays open slightly longer after a press] → only until the release, which is when the user expects the result of the press anyway.
- [A release the window never sees, such as one over a frame] → the press ends on the next pointer movement with nothing pressed, or any of the other ends in decision 3.
