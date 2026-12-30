## Context

The server already runs a bounded headless xterm per live session to maintain checkpoints. Renderer xterms can report queries, but their input is subject to the authenticated connection's presentation lease. Raw PTY history can be interpreted again during a resume or checkpoint tail.

## Goals / Non-Goals

- Answer supported queries at the native PTY before the first controlling tab, using existing emulation state and reply input path.
- Preserve the attached controller's live responses and ordinary keyboard, mouse, paste, and focus input.
- Preserve raw output, checkpoint and recording formats, and OSC 52 and OSC 7501 behavior. Reports requiring a browser's pixel geometry still require that renderer.

## Decisions

Choose the reply owner as each live PTY chunk enters the ordered output stream, holding that choice through asynchronous checkpoint parsing and delivery. Only the exact controlling attachment eligible for that output is marked as able to reply. If there is no such attachment, let headless xterm emit replies for that parser write, using its built-in device, status, mode and cursor reports. Headless xterm emits color events separately. Report OSC 4 and OSC 10–12 using the default palette and live PTY color changes rather than a device theme. Retained or restored holder bytes do not trigger server replies. The write callback is bound to the originating live process and report, and generates the reply while parsing the query terminator. A split escape sequence uses the owner of its terminating write. A fresh checkpoint starts at a parser-safe boundary and replays an incomplete prefix before delegated live bytes. New reply writes reuse the server-internal path that bypasses recording and activity input observers.

Carry a per-attachment boolean on live frames and keep unlike permissions in separate batches. A new server marks retained frames and checkpoint tails as ineligible, while an old server leaves the metadata absent. Managed clients gate parser-generated input for output that does not delegate replies to them, including checkpoint and replay. Associate permission with the exact queued byte array and track parser execution so input from real keyboard, paste, mouse, or focus events is independent of an asynchronous xterm write. The gate does not infer reply ownership from escape strings or from the lease at the time of parsing. The existing protocol lease still authorizes renderer writes. Preserve ordinary live rendering and legacy-server input behavior through additive metadata.

## Risks / Trade-offs

A controller can disconnect or lose the lease after it is assigned a query. Retrying then could duplicate a reply that already reached the PTY, so ownership is not reassigned retroactively. A bounded unavailable checkpoint cannot provide a headless reply. Older renderers that do not understand the metadata continue to be lease-gated, but may emit duplicate automatic input when a previously answered query remains in their replay. Single-reply routing requires a renderer that understands the metadata. xterm internals needed to distinguish parser activity and surface headless color events must be isolated and covered against the pinned xterm version.
