## 1. Language session isolation

- [x] 1.1 Add the isolated stdin regression with mocked streams. Build server-core and its dependencies with `npx turbo run build --filter=@terminay/server-core...`, run the test on unchanged runtime code, and confirm the simulated stream error fails the no-throw assertion.
- [x] 1.2 Attach a session-local stdin error listener before the first write. Rebuild and pass the same regression, including one exit notification, pending request rejection, and a successful request in the sibling session. Run `node --test` with `--test-force-exit --test-timeout=120000`.

## 2. Verification

- [x] 2.1 Pass the server-core language tests, including runtime, sessions, host, and adapter coverage.
- [x] 2.2 Sync the lifecycle scenario to the extension-platform spec and pass `openspec validate --all` and `node scripts/spec-coverage.mjs`.
- [x] 2.3 Pass lint and the server-core typecheck.
