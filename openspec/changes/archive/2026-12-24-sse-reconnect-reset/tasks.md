## 1. Reproduce

- [x] 1.1 Add a test of a quiet stream closed repeatedly and record it failing on unchanged code. Verified: `failed, nextRetry null, after 7 successful connections`

## 2. Fix

- [x] 2.1 Start a new retry budget after a run that stayed connected for 10 seconds (`triggers.ts`). Verified by the test of 1.1 passing
- [x] 2.2 Add tests for never connecting, dropping within 10 seconds, and a full budget after a stable connection. Verified by `node --test`
- [x] 2.3 Sync the delta into `openspec/specs/bot-triggers/spec.md`. Verified by `node scripts/spec-coverage.mjs`

## 3. Verify

- [x] 3.1 Build with `npx turbo run build --filter=@terminay/server-core...`, run the trigger tests with `node --test --test-force-exit --test-timeout=120000`, lint, typecheck and `openspec validate --all`
