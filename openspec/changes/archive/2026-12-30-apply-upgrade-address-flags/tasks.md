## 1. Regression coverage

- [x] 1.1 Reproduce both already-current paths with local release and systemd fixtures and record the failing assertions from unchanged code.

## 2. Implementation

- [x] 2.1 Apply requested address changes through both already-current paths. Verify the environment, install record, version metadata, output and restart count in the same fixture tests.
- [x] 2.2 Use local fixtures to verify flag overrides, hostname fallback, no-flag behavior, one restart with unit repair, restoration after an install record write failure, and retry after a failed restart.
- [x] 2.3 Run the daemon CLI suite, lint, typecheck and OpenSpec validation.
