## 1. Reproduce and fix

- [x] 1.1 Reproduce the bug for both setting and clearing the address. Verify startup sees port 51000 in both cases on unchanged CLI code.
- [x] 1.2 Restart the upgraded service with saved settings and report the update when either flag is provided. Verify the address and clear at the last service startup and check CLI output. Check restart counts, combined-flag precedence, readiness warnings, and retry after a failed restart.

## 2. Verify

- [x] 2.1 Run the daemon CLI suite and CLI typecheck. Run lint, specification coverage, and `openspec validate --all`.
