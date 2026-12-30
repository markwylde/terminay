## 1. Reply ownership

- [x] 1.1 Keep the failing local PTY fixture and verify that standard device/status and color queries get one server reply before attach. Assert that replies bypass input observers OSC 52 remains unanswered, and OSC 7501 keeps its separate handler.
- [x] 1.2 Gate server replies per live parser write, preserving ordered cursor state, exact PTY identity and silent restoration. Test split queries across attachment changes, mid-chunk cursor changes, process identity, and silent restored history.
- [x] 1.3 Carry the exact controller's permission in live output and suppress renderer parser-generated replies for replay and observer output. Exercise controller replies, attach/replay, observer takeover, mixed-permission batches, ordinary input and legacy-server metadata.

## 2. Verification

- [x] 2.1 Run the same PTY regression against the fix and exercise adjacent stream, presentation, and input tests.
- [x] 2.2 Run lint, typecheck, OpenSpec validation, and requirement coverage.
