## Context

The server's presentation checkpoint is `SerializeAddon` output plus explicit mouse modes (`packages/server-core/src/terminalService/presentationCheckpoint.ts`, `checkpointMouseModes.ts`). It reproduces an emulator's state when written into a fresh emulator of the checkpoint's grid. It emits no reset or erase first, and it emits nothing for a visible cursor (only `CSI ?25 l` for a hidden one).

`TerminalPanel` writes a checkpoint in one place, the `checkpoint` event branch of its render queue: `if (recovery) terminal.clear()`, `resize` to the checkpoint grid, write the bytes. A checkpoint reaches a live emulator in two ways:

- A congestion skip, or a resume the server refuses (`presentation_unavailable`, per "Post-reconnect restoration"), starts recovery: a fresh-presentation attach with `recovery: true`. This path calls `clear()`.
- Once a resume was refused, the next unpark, rebind or Retry asks for a fresh presentation directly with `recovery: false`. This path prepares nothing.

Reproduced with `@xterm/headless` and `@xterm/addon-serialize` at the versions the app ships: after `clear()` the old cursor line survives and the checkpoint's first line is appended to it; with no preparation the checkpoint is written after the whole old screen.

## Goals / Non-Goals

**Goals:**
- A checkpoint leaves the panel's emulator equal to the emulator it was serialized from, whatever the panel showed or was half-way through parsing before.

**Non-Goals:**
- Changing when the server sends a checkpoint, the replay window, or parking.
- Forcing a resize or redraw when a terminal is focused. That hides the overdraw only for programs that redraw on `SIGWINCH`, and leaves the emulator wrong.
- `terminal-workspace` "Layout changes preserve terminal presentation". It governs layout-only updates and a surviving emulator's resume; a refused resume already recovers through a checkpoint under "Post-reconnect restoration". This change does not alter when that happens.

## Decisions

**Prepare before every checkpoint, not only on recovery.** A checkpoint is a whole-display state, so whether to prepare depends on "a checkpoint arrived", not on which path asked for it. Gating on the path is what let the refused-then-fresh paths through. On a first attach the emulator is already blank, so preparation changes nothing.

**Prepare in-band: `CAN`, `RIS`, `CSI ?25 h`, written through `terminal.write`.** Measured against xterm 6.1:
- `terminal.reset()` does not reset the escape parser. After a stream cut mid-OSC, a following checkpoint is swallowed entirely; cut mid-CSI, its first character is eaten. `CAN` (0x18) aborts any CSI, OSC or DCS in progress.
- `reset()` does not touch the write buffer, and `resize()` flushes it synchronously, so output still queued from an earlier attachment would land on the blank screen. Written in-band, the preparation is parsed after anything already queued, which it then wipes.
- Neither `reset()` nor `RIS` makes a hidden cursor visible again, and the checkpoint does not show it. `CSI ?25 h` does; a checkpoint of a hidden cursor hides it again.
- `RIS` clears both buffers, scrollback, modes, scroll region and attributes. Mouse tracking and encoding come back from the checkpoint's explicit mouse modes, as "Parser-boundary recovery equivalence" already requires.

The order is: write the preparation and wait for it to be parsed, `resize` to the checkpoint grid, write the checkpoint and wait for it. The final grid is then whatever the checkpoint's ordered tail and the panel's fit make it, as today.

The preparation is written as bytes, not a string. The panel feeds xterm bytes, and only a byte write resets the UTF-8 decoder that a stream cut inside a multi-byte character leaves holding lead bytes.

**Stop a restore its attachment no longer owns.** Waiting for the preparation to be parsed opens a window the old synchronous resize and write did not have: the panel can replace its attachment (rebind, recovery, park) meanwhile, and render queues are per attachment. The helper takes an `isCurrent` check and, once the preparation is parsed, stops before the resize when it fails, so a retired attachment's checkpoint never lands on the screen its replacement is restoring. The panel clears its rendered position before the restore and sets it only when the restore completes: an emulator blanked by an abandoned restore has no position to resume from, so a parked panel attaches fresh when shown.

**A helper with a structural terminal type.** `restoreTerminalCheckpoint(terminal, checkpoint, isCurrent)` takes `{ resize, write(data, callback) }`, which both `@xterm/xterm` and `@xterm/headless` satisfy, so it is tested in Node against the same emulator and serializer the server uses. The panel's render-queue branch is checked by a structure test, as the parking wiring already is (`scripts/terminal-panel-context.test.mjs`), because the panel needs a real browser xterm.

## Boundaries

The change stays inside the renderer's presentation of one terminal session. It sends nothing to the PTY and claims no viewport control: `RIS` produces no reply, and the resize is the same checkpoint-grid resize the branch already made without forwarding it. Checkpoint bytes, preparation included, are written while the panel is not parsing live output, so the OSC 52 gate of ADR-0112 is unchanged. Parser hooks registered on the terminal (OSC 52, title, shell integration) survive `RIS`.

## Risks / Trade-offs

- [`RIS` drops local state not carried by the checkpoint] → Selection and scroll position reset, as they would on a first attach. Nothing the program set is lost: the checkpoint serializes its modes.
- [A blank frame can paint between preparation and a large checkpoint, because xterm parses big writes across several turns] → Today the same window shows the old screen with the new one being written over it; a brief blank is better than a mixed screen.

## Migration Plan

Renderer-only. Rollback restores the overdraw. No stored data changes.

## Open Questions

None.
