# ADR-0159: A management window leaves the page usable, and only a dialog is modal

Status: accepted, supersedes ADR-0053 in part
Date: 2026-12-01
Supersedes: ADR-0053 (decision 2)

## Context

ADR-0053 put every window and dialog the workspace draws inside the page into
one frame, and made that frame modal: a backdrop over the page, a focus trap,
and Escape to close. It rejected non-modal windows because they need a z-order,
focus arbitration with terminals, and rules for a window left open over a
project that changes under it.

The UI rules agreed since then (ADR-0156) say otherwise. Rule 56: Settings is
a page on a phone and a window inside Terminay from 600px, there is one window
of each kind, what is behind it can still be used, opening it again brings it
forward, and closing it returns focus to where the user was. Rule 49: Escape
never closes a window and never means Back. The owner has decided that the
rules win over older decisions.

What ADR-0053 feared is smaller than it looked. The frame's resizable kind has
two users, Settings and the performance log. Neither shows a project: both
read server and device state that is the same whichever project is in front.
The arithmetic of placement, the remembered geometry and the single frame are
unaffected.

## Decision

1. **Two behaviours, chosen by kind.** A content-sized frame is a dialog and
   stays as ADR-0053 made it: backdrop, focus kept inside, Escape and a press
   on the backdrop close it, and it stacks above whatever opened it. A
   resizable frame is a management window and is not modal.
2. **A management window takes no more than its own rectangle.** It has no
   backdrop, its layer passes pointer input through, focus is free to leave
   it, and Escape never closes it. It closes from its title bar.
3. **One of each kind, ordered by last use.** The host keeps at most one open
   window per kind. They are siblings in one stack: pressing or focusing a
   window, or asking for it again, brings it above the other windows. A dialog
   stays above every window however they are ordered.
4. **Focus goes back to where the user was.** A window remembers the last
   element outside it that had focus, not counting menus, sheets and other
   windows, and returns focus there when it closes. Opening a window moves
   focus into it, because the user asked for it; nothing else does.
5. **A page on a phone.** Under 600px, the design system's breakpoint, a
   management window fills the viewport, keeps focus, and has one header
   with Back at its start instead of Close: the content's own header when it
   draws one, with the way out at its top level, and the frame's bar
   otherwise. Escape does not leave it.
6. **Windows sit under the package's overlays.** The frame's layer is the
   `--tds-z-window` token plus its place in the stack, below the layer menus,
   sheets, confirmations and toasts use.

Decisions 1 and 3 to 6 of ADR-0053 stand: one frame, two kinds, a pure
geometry model, device-local geometry, and a host-neutral frame.

## Rejected alternatives

- **Keep Settings modal and change the rule.** The owner decided the rules
  win.
- **Make every frame non-modal.** A dialog asks one thing and must be answered
  or dismissed; letting the page behind it change is what a dialog exists to
  prevent.
- **A minimise control or a window list.** Two kinds of window do not need
  one. A window that is covered is brought forward by asking for it again.

## Consequences

- A window can be left open over a terminal. That is allowed by rule 50
  because the user opened it, and it can be moved or closed.
- Opening Edit Tab, or anything else, no longer closes Settings, so Settings
  is asked about unsaved macro edits only when it is itself closed.
- Keyboard users leave a window with Tab and return to it by asking for it
  again; the frame no longer guarantees where focus is while a window is open.
- A third kind of management window is a route kind, a default size and a
  geometry id. It needs no new stacking rule.
- Desktop's native auxiliary windows already behave this way and are
  unaffected.

## Open items

- `in-page-windows` still names Macros, Recordings and Remote Control as
  management windows in the requirements this change does not touch. They are
  Settings categories and a Home section today, not frames of their own.
