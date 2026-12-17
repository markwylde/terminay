## Context

`RemoteDesktopCanvas` (`packages/remote-desktop/src/ui/`) draws a desktop with noVNC. noVNC listens for keys on its canvas and focuses the canvas on every tap. A canvas is not editable, so a touch device never raises its keyboard. noVNC's own application solves this with a hidden text field, but the npm package ships only the core, without that code.

Each stream has a layer. Changing mode or reconnecting opens a new layer, and the old one stays visible until its replacement connects. A control layer already holds a hidden textarea, the paste catcher, which takes focus for an instant while a paste shortcut is handled.

`ServerDesktopHub` owns one canvas for the window and moves its element into the tab in use. `ServerDesktopBar` is the toolbar, and holds no state.

In-force ADRs: ADR-0129 and ADR-0132 (the clipboard belongs to the controlling window, and how a paste shortcut travels), ADR-0146 (one controlling client, enforced by the server) and ADR-0147 (bot and server desktops share the remote-desktop package and differ only in connector and authority).

## Goals / Non-Goals

**Goals:**

- Type on the server desktop from a phone or tablet, with the device's own keyboard, corrections included.
- Change nothing for a mouse.

**Non-Goals:**

- On-screen Ctrl, Alt, Super or function keys, or a key row.
- Key chords from a hardware keyboard while the on-screen keyboard is raised. With it lowered the canvas has focus and chords work as they do today.
- The bot desktop. The shared viewer gains the ability (ADR-0147), and its view can offer it later.
- Resizing or panning the desktop so the keyboard does not cover its lower part.

## Decisions

1. **A hidden textarea in each control layer, separate from the paste catcher, behind a named option.** Focusing it raises the keyboard. `RemoteDesktopCanvas` takes an optional `keyboard` prop; without it no field or listener exists, so the bot desktop is unchanged (ADR-0147: a difference is a named option that defaults to off). The field has 16px text so iOS does not zoom, sits at the layer's top left and is focused without scrolling. `autocomplete` is off and its text is cleared whenever the keyboard is lowered. Alternative: reuse the paste catcher. Rejected: it is emptied and loses focus after every paste, which would lower the keyboard.

2. **The viewer reports one state: unavailable, lowered or raised.** Unavailable means no connected control stream is on screen, so the button needs no second copy of that rule. Raised means the field has focus, so the button and the keyboard cannot disagree. A paste shortcut moves focus to the paste catcher for an instant; that is not a lowering, and focus returns to the field. Raising must happen inside the tap's own handler or iOS refuses it, so the hub calls the viewer directly rather than through an effect. Pressing the button must not take focus from the field first, or the second tap would lower and raise it again, so its pointer-down and mouse-down defaults are cancelled. The field accepts focus only from that tap: a closing menu that returns focus to where it found it is turned away.

3. **Android's Back hides the keyboard and leaves focus.** While raised, the viewer follows `visualViewport` and remembers the lowest height seen. Growing more than 150px above it means the keyboard went away, and the field is blurred, so the next tap raises it again. 150px is the threshold `TerminalPanel` uses. The first second does not count, because an earlier keyboard may still be closing. The rule is not used on Apple devices, where dismissing always moves focus and a floating keyboard would look like a dismissal. The height is multiplied by the zoom scale so a pinch does not count, and a width change starts the measurement again. Alternative: compare with the full height, as `TerminalPanel` does. Rejected: it needs a measurement from before the keyboard opened, which is missing when another field already had it open. Where the viewport never changes, such as with a hardware keyboard, only focus decides.

4. **Edits become keys by comparing the field before and after.** After each `input` event the module takes the common prefix of the old and new text, sends Backspace for what was removed and then the new characters. This handles typing, swipe, corrections, predictions, composition and dictation alike, and does not depend on `keydown`, which Android keyboards leave empty. Alternative: noVNC's `Keyboard` on the field. Rejected: it cancels every key press it understands, so the device never sees the word it would correct.
   - The field starts with a run of spaces, with the caret at its end. Backspace in an empty field raises no `input` event, so the run gives it something to remove. Removed characters of the user's own count one Backspace each. Removing any of the run adds one more, however much of it went, because a held Backspace can remove a whole word. The run is refilled when it is nearly used up, never during composition.
   - One Backspace is counted per code point, but one for a whole emoji, however many code points make it. That is what browsers and GTK programs on the desktop remove.
   - The caret is kept out of the run. A device can move it there, for example by dragging on the space bar, and typing there would push the run along as if it were text.
   - A line break is sent as Return, after any correction it committed. All of the text in an edit is sent before the field starts again.
   - Tab, Escape, Delete and the keys that move the caret are taken from `keydown`, whose default and propagation are cancelled. They, and a press on the desktop, move the desktop's caret, so the field starts again. The press is observed in the capture phase, because noVNC stops it. Keys pressed during composition are left to the device. Ctrl and Cmd shortcuts are cancelled, since selecting or cutting in the field would be replayed as Backspaces.
   - Character keysyms follow the X11 rule: printable Latin-1 as is, anything else as `0x01000000` plus the code point. Other control characters are dropped. Keys are sent by keysym alone, with no physical key code.
   - `autocapitalize` is off, because addresses and commands are typed here. Correction stays on.
   - Text pasted into the field goes through the existing paste path, under the rules of ADR-0129 and ADR-0132. That path normally presses the user's held modifiers again for noVNC to release; modifiers pressed in the field never reached the desktop, so it does not. The field starts again after a paste.

5. **The desktop does not take focus while the keyboard is raised.** noVNC's `focusOnClick` is off for that time, and the layer cancels the default of a press so its margins do not take focus either. When the button lowers the keyboard, focus goes to the canvas without scrolling, so a hardware keyboard keeps working.

6. **Losing the stream's control detaches the field at once.** The old layer can stay on screen while its replacement connects, so the field is detached both in the clean-up that stops clipboard sharing and when a layer is retired, which is all that happens when the server disconnects. Detaching reports the state itself, because browsers do not reliably raise `blur` for an element that is removed. The hub also lowers the keyboard when the tab that holds the viewer changes or leaves the screen, and when the pointer stops being coarse. *Boundary:* the server remains the authority. It discards keys on a view-only stream whatever the client does (ADR-0146).

7. **The button is the shared `Button`, shown by `(pointer: coarse)`.** The query is followed live, since a tablet can gain a mouse. The tab passes the button to the bar only when it holds the live viewer. It is wrapped in `Dark`, because the bar is dark whatever the system's setting. The bar's own `button` styles exclude shared buttons with a selector that adds no weight. With the button, the bar uses a tighter gap and may wrap, so nothing leaves a 320px screen or is lost when text is enlarged.

8. **Terminay's shortcuts apply as they do with focus on the canvas.** The app looks for its bindings before any element sees a key. Changing that is not part of this work.

9. **E2E against a stand-in desktop in the page.** The E2E image has no display server. A browser fixture mounts the production hub and tabs over a transport that speaks enough of the remote framebuffer protocol to connect, and records the keys and clicks it receives. It bypasses the server's message filter, which has its own tests; the field sends only the key message that filter already allows. The raised keyboard itself cannot be seen in a headless browser, so the test asserts focus and the keys that arrive.

## Risks / Trade-offs

- [The keyboard covers the lower part of the desktop] → Out of scope here and stated in the pull request. The user can lower the keyboard to look.
- [A composing keyboard, such as Pinyin, sends its intermediate letters and then removes them] → The final text is right. Waiting for composition to end would delay all typing on Android, which composes every word.
- [The desktop's caret moves without the field knowing, for example when a program autocompletes] → A later correction could remove the wrong characters, as with any remote keyboard. Enter, arrows and taps start the field again.
- [The real keyboard is not exercised by automation] → The pure parts are unit tested with the event sequences iOS and Android produce, and the pull request asks for a check on a phone. That check includes Space as the first key, which some keyboards treat specially after another space.

## Migration Plan

None.

## Open Questions

None.
