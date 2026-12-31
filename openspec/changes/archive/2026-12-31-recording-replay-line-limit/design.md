## Context

The server owns both cast capture and replay reads. Replay indexes read complete newline-delimited asciicast records at 256 KiB per request. The writer budgets raw UTF-8 bytes, while JSON expands a NUL to six bytes. ADR-0044 requires per-event work proportional to the incoming event. ADR-0210 governs buffered cast writes.

## Goal

Make new output accepted by the recorder replay completely, with byte-for-byte preservation of valid UTF-8 output through JSON escaping, record splitting and replay.

## Decisions

- Measure a candidate event after serialization. Include the timestamp, event code, payload quotes and terminating newline in the byte budget. Preserve the existing raw event size guard.
- Keep a fast path for fitting events. On overflow, split at Unicode code-point boundaries using UTF-8 byte lengths from the same JSON serializer. Size each piece against its actual event envelope. Apply the same event encoding to output, filtered input, markers, resizes and exit events. The first piece carries the capture's elapsed time and continuations share its timestamp.
- Keep normal whole-record reads and the existing frame transport. Increasing the read limit would move the boundary, and reserving six bytes for every raw byte would unnecessarily fragment ordinary output.
- Prepare all lines for an event before writing any. Append them synchronously in the same writer turn before calling state listeners or the sidecar ramp, so callbacks cannot interleave another event with continuations. Keep one buffered append per line and count only successfully appended lines and bytes. The first captured input still requests its immediate sidecar write after the event. An event whose payload cannot fit even after splitting, or a failed append, uses existing recording failure handling.

## Scope

The writer streams bounded lines for new captures. Existing casts stay on disk as written. The bug fix does not require a rollout sequence or a format migration.
