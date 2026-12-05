## Context

`runCli` in `packages/server-core/src/aiService/cliProvider.ts` spawns the
Codex or Claude Code CLI and accumulates its stdout and stderr for parsing.
Node delivers each stream as a sequence of `Buffer` chunks whose boundaries
follow the OS pipe reads, not UTF-8 character boundaries. `runCli` decoded each
chunk independently with `chunk.toString('utf8')`, so a character whose bytes
straddled two chunks became replacement characters (#763).

## Goals / Non-Goals

**Goals:**

- A multibyte character split between two stdout or stderr reads is decoded
  intact.
- Output bounding and credential redaction keep working.

**Non-Goals:**

- Changing how much output is accepted, or the timeout and cancellation
  behaviour.
- Special handling for genuinely malformed UTF-8: Node's decoder still emits
  U+FFFD for bytes that are not a valid sequence.

## Decisions

**Decode each stream as one UTF-8 stream with `setEncoding('utf8')`.** Calling
`child.stdout.setEncoding('utf8')` and `child.stderr.setEncoding('utf8')`
before the `data` handlers makes Node hold an incomplete trailing sequence in
a `StringDecoder` until the next chunk completes it, so the `data` events carry
strings decoded across boundaries. `append` already accepts a string, so the
accumulation is unchanged; the byte-count bound now counts the decoded bytes
exactly rather than over-counting each split half as a three-byte replacement
character.

Alternative considered: concatenate the raw `Buffer` chunks and decode once at
the end. Rejected: the output cap must stop an unbounded CLI early, and
decoding as output arrives is the smaller, idiomatic change that keeps the
existing bound where it is. Counting raw bytes for the cap and decoding once at
the end would also stop early, but it holds every buffer until the end and
replaces the streaming accumulation with a second path.

Alternative considered: keep a `StringDecoder` and feed each chunk to it.
Equivalent to `setEncoding('utf8')`, which Node implements with exactly that;
the stream method is the smaller change.

Boundary: this is inside Terminay Server's provider-subprocess handling. No
project/window or terminal-session boundary is crossed, and no client sees raw
provider output.

## Risks / Trade-offs

- [The output cap now counts decoded bytes; a split character's bytes are
  counted when the character completes rather than when its first bytes
  arrive] → at most three bytes of delay, far below the cap's granularity.
- [Invalid UTF-8 still becomes U+FFFD] → unchanged and correct; the issue is
  about valid characters split by chunk boundaries.
- [On the drain-grace path, if the request settles after the CLI exits but
  before `close`, `finish` destroys the streams and a partial trailing
  character still held by the decoder is dropped without a U+FFFD] → harmless:
  the bytes belong to a provider that has already ended, the output is only
  used for a result or an error message, and the normal `close` path flushes
  the decoder.
