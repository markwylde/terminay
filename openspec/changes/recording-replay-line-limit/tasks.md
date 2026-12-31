## 1. Reproduction

- [x] 1.1 Record a 48 KiB NUL block followed by `done` from the controllable PTY. Confirm offset-based reads fail with `chunk_limit` through the service and an internal query error through the framed client on unchanged production code.

## 2. Writer and replay verification

- [x] 2.1 Enforce the full serialized event line budget in the recorder while preserving event order and timing. Verify complete 256 KiB service and framed reads through EOF with byte-for-byte output equality. Tag the regression for `Writer integrity`.
- [x] 2.2 Test exact-fit lines and mixed escaped and multibyte output across a boundary. Verify ordering, timing and byte metadata. Exercise split events in the buffered-write test, which covers `A recorded event is written without a disk flush`.
- [x] 2.3 Run the recording tests, lint, type checking, OpenSpec validation and the specification coverage check.
