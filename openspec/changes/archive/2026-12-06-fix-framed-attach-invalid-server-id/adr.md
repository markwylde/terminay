# ADR review: fix-framed-attach-invalid-server-id

- ADR review completed for this change.
- No new durable architectural decision was introduced. This change is a
  correctness fix inside the existing framed connection host; it adds no
  pattern, technology, boundary, or contract.

## In-force ADR context reviewed

The currently in-force decisions that constrain the framed connection host were
reviewed:

- `ADR-0005` sandboxed, origin-bound client hosts.
- `ADR-0012` PWA framed session host.
- `ADR-0013` device-bound host approval and channel-only credentials.
- `ADR-0047` a window is one server running the host bundle (in force; it
  supersedes `ADR-0018`, which superseded `ADR-0008`). Superseded `ADR-0008` was
  treated as historical context only.

None of these are revisited, diverged from, or superseded by this change.
