## Why

With append-newline turned off, a dictated transcript can still run commands. When the transcription provider returns line breaks (for example `"echo one\nrm -rf build\nand then"`), Terminay types them into the terminal, so the shell runs every complete line before the user has read it. The dictation spec already says dictation never presses Enter unless append-newline is enabled; the server breaks that promise.

The cause: transcript normalization strips terminal controls but keeps line feeds and tabs, and trims only the ends. The transcript is then written to the PTY as typed input, where a line feed is Enter and a tab triggers shell completion. Carriage returns, vertical tabs and form feeds are deleted rather than kept, which glues the words on either side together (`first\rsecond` becomes `firstsecond`).

## What Changes

- A dictated transcript is inserted as one line. Every line break or tab, with any spaces around it, becomes one space; leading and trailing whitespace is removed. Line breaks include carriage return, line feed, vertical tab, form feed, next line (U+0085), and the Unicode line and paragraph separators.
- A provider wrapper (code fence or `Transcript:` label) is removed even when the reply starts with a line break.
- The transcript returned to the client is the same single line, without the appended newline.
- The only Enter dictation writes is the trailing newline added when append-newline is enabled.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `dictation`: a new requirement that the inserted transcript is a single line, with scenarios for multi-line, tab and whitespace-only provider replies.

## Impact

- `packages/server-core/src/aiService/dictation.ts` (`normalizeTranscript`) and `packages/server-core/test/dictation-matrix.test.mjs`.
- `stripTerminalControls` in `bounds.ts` is unchanged; it also prepares terminal context for AI metadata, where newlines are kept on purpose.
- No protocol, settings, or client change. The client's bracketed-paste wrapper for multi-line text stays as it is; server transcripts no longer reach it with line breaks.
