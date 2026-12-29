## 1. Reproduce

- [x] 1.1 Run the content-adapter regressions on unchanged server code and capture the stale line and missing-file failures.
- [x] 1.2 Capture the standalone baseline before changing the adapter. Call `project.root.update` between indexed reads and verify metadata and lines for the shared relative path, access to a current-root-only path, and refusal of a previous-root-only path.
- [x] 1.3 Verify the adapter refuses text requests while the project is closed and exposes the stale index on reopening the same project ID before the fix.

## 2. Implement and verify

- [x] 2.1 Key the project text index by authorized content service and rerun the same regressions. Verify metadata and lines reflect the active root, old-root-only paths fail, and the standalone index advances across metadata requests to the same service.
- [x] 2.2 Run the adjacent folder, grant, and index tests, lint, typecheck, OpenSpec validation, and requirement coverage.
