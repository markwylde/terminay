## Context

`RemoteDesktopCanvas` (`packages/remote-desktop/src/ui/`) draws a desktop with noVNC. noVNC listens for keys on its canvas and focuses the canvas on every tap. A canvas is not editable, so a touch device never raises its keyboard. noVNC's own application solves this with a hidden text field, but the npm package ships only the core, without that code.

Each stream has a layer. Changing mode or reconnecting opens a new layer, and the old one stays visible until its replacement connects. A control layer already holds a hidden textarea, the paste catcher, which takes focus for an instant while a paste shortcut is handled.

`ServerDesktopHub` owns one canvas for the window and moves its element into the tab in use. `ServerDesktopBar` is the toolbar, and holds no state.

In-force ADRs: ADR-0146 (one controlling client, enforced by the server) and ADR-0147 (bot and server desktops share the remote-desktop package and differ only in connector and authority).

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

1. **A hidden textarea in each control layer, separate from the paste catcher.** Focusing it raises the keyboard. The paste catcher is emptied and loses focus after every paste, which would lower the keyboard. When a paste shortcut ends while the keyboard is raised, focus goes back to this field. It has 16px text so iOS does not zoom, sits at the layer's top left, and is focused without scrolling. It is hidden from assistive technology until raised, then labelled "Type on the desktop".

2. **Focus is the state.** The keyboard is raised exactly while the field has focus. The viewer reports focus and blur, and the button shows that report, so the two cannot disagree. Raising must happen inside the tap's own handler or iOS refuses it, so the hub calls the viewer directly rather than through an effect. Pressing the button must not take focus from the field first, or the second tap would lower and raise it again, so its pointer-down and mouse-down defaults are cancelled.

3. **Android's Back hides the keyboard and leaves focus.** The viewer also watches `visualViewport`. Once the viewport has shrunk by more than 150px while raised, growing back to within that of its full height counts as a dismissal. This is the threshold `TerminalPanel` uses. A width change starts the measurement again, so turning the device is not a dismissal. Where no viewport change is ever seen, such as with a hardware keyboard, only focus decides.

4. **Edits become keys by comparing the field before and after.** After each `input` event the module takes the common prefix of the old and new text, sends Backspace for what was removed and then the new characters. This handles typing, swipe, corrections, predictions and composition alike, and does not depend on `keydown`, which Android keyboards leave empty. Alternative: noVNC's `Keyboard` on the field. Rejected: it cancels every key press it understands, so the device never sees the word it would correct.
   - The field starts with a run of spaces. Backspace in an empty field raises no `input` event, so the run gives it something to remove. Removing any of the run counts as one Backspace however much was removed, because a held Backspace can remove a whole word. The run is refilled when it is nearly used up, never during composition.
   - Enter arrives as a line break in the text, after any correction it committed, and is sent as Return. The field then starts again.
   - Tab, Escape and the arrows are taken from `keydown` and their default is cancelled. They, and a tap on the desktop, move the desktop's caret, so the field starts again. Keys pressed during composition are left to the device.
   - Character keysyms follow the X11 rule: Latin-1 as is, anything else as `0x01000000` plus the code point.
   - `autocapitalize` is off, because addresses and commands are typed here. Correction stays on.

5. **The desktop does not take focus while the keyboard is raised.** `focusOnClick` is off for that time, and noVNC already cancels the defaults of touch and mouse presses. When the keyboard is lowered by the button, focus goes to the canvas so a hardware keyboard keeps working.

6. **Ending the stream's control detaches the field at once.** The old layer can stay on screen while its replacement connects, so the field is detached in the same clean-up that stops clipboard sharing, not when the layer goes. Detaching reports the keyboard lowered itself, because browsers do not reliably raise `blur` for an element that is removed. The hub also lowers it when the tab in use changes or leaves the screen. The server remains the authority: it discards keys on a view-only stream (ADR-0146).

7. **The button is the shared `Button`, shown by `(pointer: coarse)`.** The hub's tab passes it only when it holds the live viewer. The media query is followed live, since a tablet can gain a mouse. The bar's own `button` styles exclude shared buttons, so its size and pressed look come from the design system, held dark like the rest of the bar.

8. **E2E against a stand-in desktop in the page.** The E2E image has no display server. A browser fixture mounts the production hub and tab over a transport that speaks enough of the remote framebuffer protocol to connect, and records the keys and clicks it receives. The raised keyboard itself cannot be seen in a headless browser; the test asserts focus and the bytes that arrive.

## Risks / Trade-offs

- [The keyboard covers the lower part of the desktop] → Out of scope here and stated in the pull request. The user can lower the keyboard to look.
- [A composing keyboard, such as Pinyin, sends its intermediate letters and then removes them] → The final text is right. Waiting for composition to end would delay all typing on Android, which composes every word.
- [The desktop's caret moves without the field knowing, for example when a program autocompletes] → A later correction could remove the wrong characters, as with any remote keyboard. Enter, arrows and taps start the field again.
- [The real keyboard is not exercised by automation] → The pure parts are unit tested with the event sequences iOS and Android produce, and the pull request asks for a check on a phone.

## Migration Plan

None.

## Open Questions

None.
