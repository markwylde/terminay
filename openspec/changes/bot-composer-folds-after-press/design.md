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
2. **Defer only for the press that caused the blur.** A capture-phase `pointerdown` listener on the window notes the pointer whose press began in the current task, and forgets it in the next. Blur from a press happens in that same task, so a fold requested then waits for that one pointer; a fold requested any other way (Tab, a script moving focus) runs in the next task as before, whatever else is held. No set of held pointers is kept, so a release that went missing earlier cannot hold back a later fold, and a second button or finger pressed meanwhile neither ends nor extends the wait. After the press ends, the fold still waits one task, so the `click` from that same release is dispatched first.
3. **A lost release does not strand the box open.** The press ends on that pointer's `pointerup` or `pointercancel`, a `pointermove` of it with no buttons held (a release over a frame), the window's own `blur` (capture also sees element blurs, which are ignored), or `dragend`; failing all of those, after five seconds. A deferred fold is cancelled when the composer unmounts, and a newer press replaces an older one's wait.
4. **Presses inside frames are out of reach.** A press inside a frame (such as the bot banner) never reaches the parent window, so the composer folds at once as before; the banner sits above the chat, so that fold moves nothing under such a press.

## Boundaries

Renderer-only, inside the bot chat composer. No preload, IPC, server, or project/window boundary is crossed.

## Risks / Trade-offs

- [The composer stays open slightly longer after a press] → only until the release, which is when the user expects the result of the press anyway.
- [A release the window never sees, such as one over a frame] → the press ends on the next pointer movement with nothing pressed, any other end in decision 3, or the five-second cap.
