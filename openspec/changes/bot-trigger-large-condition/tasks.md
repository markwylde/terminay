## 1. Tests

- [x] 1.1 Regression tests tagged `@covers bot-message-log: Scoped trigger management`: list past a 7000-byte command, read a 9000-byte one, create and update with 9000 and 32768 bytes. Verify: all fail on unchanged code.

## 2. Server

- [x] 2.1 Bound trigger summaries and the run firing in `runtimeTriggers.ts`. Verify: the create, update and list tests pass, and a test enables, runs, resets and retries a large trigger.
- [x] 2.2 `triggers_get` `part` (prompt, condition, gate) with its schema and descriptions. Verify: a test rebuilds the whole condition and gate from slices and refuses a crossed or stale cursor and a written-back cut condition; large headers and gate are covered; the existing argument-refusal test is updated.
- [x] 2.3 `pageRecords` always holds an item, tagged `@covers bot-message-log: Bounded context and paginated tools`. Verify: a test pages past an oversized row, for a plain and an executions list.

## 3. Checks

- [x] 3.1 build server-core's dependencies, server-core tests and typecheck, lint, `openspec validate --all`, `node scripts/spec-coverage.mjs`, `node --test --test-force-exit --test-timeout=120000 scripts/spec-task-links.test.mjs`. Verify: all exit 0.
