## 1. Reproduce

- [x] 1.1 Tests showing a paired client mints an invite, and signing in uploads records, with no consent; run them on unchanged code. Verify: they fail; output recorded for the PR.

## 2. Contract

- [x] 2.1 `accountServerProof`, consent code and response shapes in `packages/protocol`, fixtures, `docs/contracts/account-access.md`. Verify: `node --test` of the fixture test.

## 3. Server

- [x] 3.1 Consent in `ServerInviteAuthority`, state version 2. Verify: server-core tests for every path, restart, account switch, save failure, request bound.
- [x] 3.2 `/api/account-access/status`, proof on `/api/invites/*`. Verify: invite flow tests over the pairing host.
- [x] 3.3 `account-access` command over the approval socket. Verify: CLI and socket tests.

- [x] 3.4 `terminay daemon account-access [allow CODE | off]`, `daemon-cli` delta, operator runbook. Verify: `apps/terminay-cli` tests.
- [x] 3.5 ADR-0237 and `adr.md`; ADR-0230 and 0231 untouched. Verify: `git diff --stat openspec/adr`.

## 4. Desktop

- [x] 4.1 `AccountSync` asks eligibility, reconciles and opts out. Verify: `desktop-account-sync` tests, including offline, restart, account switch, concurrent disable.
- [x] 4.2 Host state, actions and main-process grant for the Local server. Verify: protocol host tests.
- [ ] 4.3 Consent dialog, Server Settings control, accurate copy. Verify: UI tests and screenshots, light and dark, wide and narrow.

- [x] 4.4 Rename `@covers` tags, add one per added or modified requirement. Verify: `node scripts/spec-coverage.mjs`.
- [ ] 4.5 Extend `e2e/account-sync.spec.ts` for the question, decline and Settings control. Verify: Docker E2E.

## 5. Verify

- [ ] 5.1 `openspec validate --all`, `node scripts/spec-coverage.mjs`, lint, typecheck, unit tests, Docker E2E. Verify: all pass.
