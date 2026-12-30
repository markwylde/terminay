## Context

The panel serializes terminal writes and can discard queued successors after overflow, read-only presentation, or an uncertain handoff. The discard can outlive the panel that started the paste. The server owns the PTY, knows which writes it accepted, and orders interactive and authorized programmatic input per session.

## Goals

Keep later input outside an abandoned paste and preserve healthy paste continuation. Maintain the current ordering, byte bounds, progress UI, and presentation lease.

## Decisions

- The panel identifies each multi-write bracketed paste with an opaque ID and labels its start, continuation, end, and Stop write. The optional metadata travels on `terminal.input`. The existing raw bytes still carry the opening and closing sequences. The panel keeps the closing sequence within one bounded write. The same metadata covers bracketed text that reaches ordinary input and needs chunking.
- The server validates bounded metadata and its agreement with the outer delimiters after checking the attachment, presentation holder, and write scope. The ID is at most 36 ASCII characters. A start must have its full opening prefix and an end its full closing suffix. Stop carries exactly the closing marker. Tagged bodies contain no ESC bytes, consistent with xterm's paste sanitization. The extra metadata fits within the existing 16 KiB write limit and 64 KiB default header budget. Store at most one accepted open paste per session in the ordered input adapter, scoped to the authenticated client and paste ID. Set and clear that state only on successful PTY input. A same-panel continuation can match across attachment IDs. Retiring the session drops its state.
- The first authorized unrelated write, including a different paste start, closes an open paste at the head of that same queue. A duplicate start for the same open paste and orphan continuation or end writes fail with the distinct `bracketed_paste_interrupted` reason. A redundant or unmatched Stop is a no-op. If a synthesized close fails, retain the open state and fail that write before forwarding its bytes. The panel discards remaining chunks and their successors, releases capacity, cancels progress, and shows the existing interruption notice on a rejected continuation, including during handoff. Ordinary input has no paste metadata. Read-only or unauthorized commands fail before recovery. Programmatic sources keep their existing authorization and enter the ordered queue as unrelated writes.
- A renderer-only closer would depend on delivery from a panel that may have lost write authority. Unconditional closing would send literal escape bytes when the opening never reached the PTY or the original end had already arrived. Inspecting arbitrary raw input would confuse bracket-like text with application paste framing.

## Risks / Trade-offs

- Unrelated authorized input can arrive while clipboard chunks are streaming. Closing before it protects command boundaries, and rejected tail chunks keep the rest of that interrupted paste out of the shell.
- The server-bundled UI and server use the new metadata together. Attachment callers that omit it keep their raw input contract, and the existing operation handler on an older server ignores extra payload fields and receives the renderer's original paste bytes and Stop marker.
- State follows the live server session through client disconnect and lease handoff. It needs no durable storage for this change. Close delivery is measured by PTY write acceptance. A rejected PTY write prevents newer user bytes from being sent in that operation. A lost client response leaves the accepted server state intact.
- Server-generated terminal query replies keep the direct PTY path defined by ADR-0245 and do not trigger paste recovery. Ordering those emulator replies with clipboard text requires separate handling because withholding a reply can stall the foreground program.
