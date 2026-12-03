# ADR-0162: A server UI reads the clipboard only for a paste the host saw

Status: accepted, supersedes ADR-0132 in part (its consequence that Edit › Paste is best effort)
Date: 2026-12-03
Supersedes: ADR-0132 (only the consequence "Edit › Paste from the menu still goes through the native event. In Desktop that path is best effort."; every decision of ADR-0132 continues)

## Context

A Desktop window runs code its server supplied (ADR-0005). The preload lets that code ask the main process for the clipboard so a terminal paste can insert copied files, text or images (ADR-0113, ADR-0132). The main process answered any such request from the bound document, so a server could sample the person's clipboard at will (#742). ADR-0132 assumed reads happen on a paste shortcut, but only the renderer enforced it, and the renderer is the party being constrained. ADR-0132 also left Edit › Paste as a best-effort native event, which a host-enforced gesture can no longer leave unarmed.

## Decision

1. **The main process decides when a read is a paste.** It watches trusted input on the bound window (`before-input-event`, `before-mouse-event`) and owns Edit › Paste as its own menu click. The platform's paste shortcut, Edit › Paste, or the first click after a context menu is opened in the window arms a grant for that document.
2. **A grant permits one read, briefly, in a focused window.** The next text or upload read consumes it. It lapses after two seconds, on blur, and when the document is replaced. Without one, the read is refused and reveals nothing.
3. **Follow-on reads ride the first read's authority.** Copied-file parts stay bound to the token a permitted upload read issued.
4. **No token crosses to the renderer.** The grant lives in the main process; the preload API is unchanged.

## Consequences

- A server UI cannot read the clipboard in the background; it gets one read per paste the person makes in its window.
- Any new clipboard-reading route in Desktop must come from an input the main process can observe, or arm the grant itself as Edit › Paste does.
- Test harnesses cannot read the clipboard through the bridge without a real input; they read it from the main process instead.
