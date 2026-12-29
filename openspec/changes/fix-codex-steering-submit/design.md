## Context

The live Codex TUI v0.180.0 with GPT-6.2 Sol high kept a 664-byte prompt in its
composer after Terminay reported 665 bytes written. A standalone Enter
submitted the draft. The same failure occurred with a literal line break.
Sending one explicit bracketed paste followed by Enter yielded a single
submitted multiline prompt. The regression fixture models the observed
paste-burst behavior and records submitted prompts separately from PTY writes.

## Goals / Non-Goals

**Goals**

- Submit a paste to a compatible foreground program in one
  `write_terminal` call and preserve its text.
- Share the write policy across the standalone adapter and the MCP host.

**Non-Goals**

- Changing other submission APIs or choosing behavior from the process name.
- Acknowledging foreground application submission in the MCP response.

## Decisions

- Use the existing terminal presentation checkpoint's DECSET 2004 state.
  Resolve the body within the existing per-terminal submission queue, before
  sending it. The bracketed branch of `commandPasteInput` wraps the text
  verbatim. Write the complete frame as one body, followed by each named key
  and the submitting Enter with the existing pause between writes.
- Restrict framing to plain text with `submit: true`. Pass caller-supplied
  C0 controls, DEL and C1 controls through the raw path. Tab, LF and CRLF
  qualify for framing. A bare CR stays raw. This preserves the established
  handling of escapes, including caller-supplied paste markers. Check the
  framed body's UTF-8 byte length against the per-write input limit. If only
  the framing exceeds the limit, keep the raw write. Existing validation
  still refuses over-limit raw input, and each key is its own write with its
  own limit. The result counts all bytes written to the PTY.
- Keep the project's MCP reach, approval and PTY authorization checks.
  Each host continues to use its authorized writer. Cancellation, failure
  and ordering continue to be owned by the per-terminal submission queue.
  An aborted call returns the existing cancellation error and sends no
  pending keys. A body already accepted by the PTY stays in the composer.

## Risks / Trade-offs

When the terminal reports unknown mode or cannot accept a complete frame
within the existing bound, the tool retains the raw write timing. The
foreground program controls how it interprets those bytes.
