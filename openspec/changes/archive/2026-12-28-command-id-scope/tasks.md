## 1. Regression evidence

- [x] 1.1 Run the reproduction on unchanged production code. Verify six cross-connection cases return the wrong revision and the same-connection template retry passes.

```sh
timeout 150 node --test --test-force-exit --test-timeout=120000 --test-name-pattern='command ID' packages/server-core/test/{workflow-composition,automation-protocol,macro-protocol,settings-protocol,shell-profile-protocol}.test.mjs
```

## 2. Protocol adapters

- [x] 2.1 Keep wire IDs in the dispatcher for workflow template upsert, remove, reorder, and replace, automation upsert, remove, and set-enabled, macro upsert, remove, replace, and reset, and settings update and both reset variants. Inspect every call site, then run the reproduction. Verify expected revisions still reach the repositories and macro replace preserves supplied categories.
- [x] 2.2 Stop forwarding wire IDs for shell profile create, update, reorder, delete, set-default, set-cwd-policy, and reset. Assign each create an opaque `profile:<24 lowercase hex>` ID. Update the existing shell profile release test to verify replay only while retained on the same connection and a stale create on a separate connection is rejected. Run that suite and the reproduction, including the shared settings and shell profile cache case.

## 3. Verification

- [x] 3.1 Run the reproduction command again and verify every case passes. Include the before and after results in the PR Reproduction section.
- [x] 3.2 Run `npm run lint`, `npm run typecheck:workspaces`, `npx turbo run build --filter=@terminay/server-core...`, and the bounded server-core tests via `npm run test:ci --workspace @terminay/server-core`. Run broad commands through the Terminay heavy command wrapper. Run `node scripts/spec-coverage.mjs` and `openspec validate --all`.
- [x] 3.3 Verify an in-flight protocol retry for macros and settings commits once, returns the original outcome with the retry correlation ID, and publishes one change event.
