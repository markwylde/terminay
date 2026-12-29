## 1. Commit path and session lifecycle

- [x] 1.1 Verify the standalone and embedded host hooks are wired to the named root edit. Run host binding checks and the protocol regression, including a delayed host commit to exercise language requests during Git rebinding.
- [x] 1.2 Verify project-scoped synchronous retirement and asynchronous child shutdown with multiple providers, pending startup, late results, and queued diagnostics.

## 2. Regression verification

- [x] 2.1 Run the root-edit regression before and after the fix. Verify replacement starts in the new root, old-session stop, other-project isolation, and preservation on rejected edits and same-canonical-root aliases.
- [x] 2.2 Run Server Core tests, lint, typecheck, OpenSpec validation and spec coverage.
