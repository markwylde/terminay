## Context

`DictationService.transcribe` (`packages/server-core/src/aiService/dictation.ts`) receives the provider's text, runs `normalizeTranscript`, revalidates the exact target, and writes the text through `authority.writeInput` — the normal PTY input path — appending `\n` only when append-newline is enabled. `normalizeTranscript` calls the shared `stripTerminalControls` (`bounds.ts`), which removes ANSI/OSC sequences and C0 controls except `\n` and `\t`, and deletes `\r`, `\v` and `\f`. It then strips a leading code fence or label, strips a trailing fence, and trims the ends. Interior `\n` and `\t` reach the PTY.

In-force ADRs: ADR-0011 (security trust-boundary model) treats provider output as untrusted at the server boundary; ADR-0057 (nothing written into a terminal is a secret) and ADR-0182 (server replies to a program's status query are not input) describe the PTY input path this write uses. ADR-0142 (custom dictation TLS policy is request-local) governs transport only.

## Goals / Non-Goals

**Goals:**
- No transcript byte is Enter or Tab unless it is the append-newline suffix.
- Words separated by any line break stay separated by one space.

**Non-Goals:**
- Changing `stripTerminalControls`, which also prepares AI metadata context where newlines matter.
- Wrapping dictation in bracketed paste; shells without paste support would still run each line, and tabs would remain.
- Multi-line dictation as a feature.
- Changing the client's `formatDictationTranscriptForTerminal`; it still wraps any multi-line text it is given.

## Decisions

**Collapse in `normalizeTranscript`, on the server.** The boundary is the server's PTY input path (ADR-0011): the transcript is untrusted provider output written as keystrokes into a terminal session. Normalizing on the server, before revalidation and write, covers every client and provider. Normalizing in the client would trust the client to protect the terminal.

**Map every line break to `\n` before stripping controls.** `stripTerminalControls` deletes `\r`, `\v` and `\f`, which would glue words together, and passes `\u0085`, `\u2028` and `\u2029` through, which Unicode-aware programs inside the terminal may treat as line breaks. Normalization first replaces `[\r\v\f\u0085\u2028\u2029]` with `\n`, then strips controls.

**Trim before and after removing wrappers.** The fence and label patterns are anchored to the start, so a reply starting with a line break would keep its opening fence while losing the closing one. Trimming first lets both match; trimming again removes whitespace the wrapper left.

**Collapse last, in one linear pass.** After trimming, `.replace(/[ \t\n]+/g, run => /[\t\n]/.test(run) ? ' ' : run)` replaces each run of spaces, tabs and line feeds that holds a tab or line feed with one space, and leaves runs of plain spaces as dictated. The single character-class match cannot backtrack quadratically on long runs of spaces. Collapsing after trimming keeps an all-whitespace reply empty, so the existing `empty_output` rejection still applies and nothing is written.

## Risks / Trade-offs

- [A user wanted a multi-line paste by voice] → Dictation has never specified multi-line insertion, and the spec forbids Enter mid-transcript; one line is the safe reading.
- [Other Unicode whitespace next to a line break, such as a no-break space] → Kept as dictated; it is not Enter or Tab to a terminal.

## Migration Plan

None. The change takes effect on the next server start.
