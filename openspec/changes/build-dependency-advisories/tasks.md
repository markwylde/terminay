## 1. Lockfile and overrides

- [x] 1.1 Apply `npm audit fix` (no `--force`) at the repository root; verify `npm audit` drops from 19 advisories and the `tuf-js` chain is cleared.
- [x] 1.2 Raise the `minimatch` override in `package.json` from `11.0.8` to `11.0.10`, then run `npm install`; verify `npm ls minimatch` reports 11.0.10, `npm audit` no longer lists `minimatch` or `@npmcli/arborist`, and the total is 13.
- [x] 1.3 Run `npm ci` and verify it exits 0 with no further lockfile changes.

## 2. Evidence

- [x] 2.1 Record the before/after `npm audit` counts in `openspec/adr/evidence/tar-glob-build-advisories.md`; verify they match a fresh `npm audit`.

## 3. Verification

- [x] 3.1 Run `npx turbo run build --filter=@terminay/server-core...` and verify it exits 0.
- [x] 3.2 Run the installer tests that cover packing, extraction and real installs (`node --test --test-force-exit --test-timeout=120000 packages/server-core/test/npm-client.test.mjs packages/server-core/test/installer-npm-parity.test.mjs packages/server-core/test/extension-installer.test.mjs packages/server-core/test/built-in-extension-installer.test.mjs`) and verify they pass on the pinned `tar@7`.
- [x] 3.3 Run `openspec validate --all` and verify this change validates (other changes' failures are pre-existing on `main`).
- [x] 3.4 Verify `git diff --stat main...HEAD` touches only `package.json`, `package-lock.json`, the evidence file, and `openspec/changes/build-dependency-advisories/`.

## 4. Ship

- [ ] 4.1 Commit, push the branch to `origin` (Gitea), and open a PR with `tea` whose body carries the Reproduction before/after and `Refs #785`; verify the PR exists.
- [ ] 4.2 Wait for the Gitea Actions statuses on the PR head SHA; for every failure read the logs, fix, push and re-wait; verify every status is `success` or `skipped` (an empty status list is not success).
- [ ] 4.3 After markwylde merges, archive this change through its own PR on branch `issue-785-archive-build-dependency-advisories`; verify `openspec validate` passes on it.
