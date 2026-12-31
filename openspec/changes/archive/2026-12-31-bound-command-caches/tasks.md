## 1. Reproduction

- [x] 1.1 Run the repeated-edit regression against unchanged server-core and verify both repositories still replay the oldest successful outcome.

## 2. Repository retention

- [x] 2.1 Apply a shared count- and byte-bounded FIFO to both repositories, preserving exact direct retries. Verify the repeated-edit regression passes.
- [x] 2.2 Verify FIFO eviction at the entry and byte boundaries, including multi-byte command IDs and oversized replies. Check that replays return isolated copies, leave commits and settings notifications unchanged, and that failed writes can be retried. Exercise the settings lookup used by direct shell profile mutations.
- [x] 2.3 Run lint, typecheck, server-core tests, and OpenSpec validation and coverage checks.
