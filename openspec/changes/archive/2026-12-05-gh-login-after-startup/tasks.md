## 1. Reproduce

- [x] 1.1 Add `extensions/github/test/gh-login-after-startup.test.mjs`, running `createCliTokenStore` against a temporary directory with a real `node:fs` watch: a login written after startup, and `hosts.yml` atomically replaced twice. Verified: on unchanged code both tests fail (`undefined` instead of the new token; `gho_second` instead of `gho_third`).

## 2. Fix

- [x] 2.1 Rework `createCliTokenStore` load as watch-before-read: arm the watch, then read; cache only under a live watch; drop a failed read if it is still the cached one. Verified: test 1.1 "login after startup" passes; unit tests in `parsing.test.mjs` show a failed read is retried and a store whose watch throws reads on every lookup.
- [x] 2.2 Add one `invalidate` for the watch callback: forget then close the watcher, clear the cache, `fromGh`, `rejectedGh`, `'file'` rejections and non-environment `lastSource`. Verified: test 1.1 "replaced more than once" passes; a unit test shows a rejected file token is not offered again until a change, then the new one is.
- [x] 2.3 In `extensions/github/src/index.ts`, forward the watcher's `error` to the change callback. Verified: test 1.1's real watch adapter uses the same wiring, and a unit test shows an error drops the cache so the next lookup reads again.
- [x] 2.4 In `extensions/github/src/forge.ts`, cache the viewer per origin together with its token and refetch when the token differs. Verified: a test in `forge.test.mjs` switches the CLI token and sees the new login from `accounts()`.
- [x] 2.5 Decide a change by the file's version (`stat` mtime, size and inode, passed from `index.ts`), taken before each read, not by the watch event: a watch event only re-reads; a new version clears `gh` results and rejections; a `gh` rejection pending across a change is dropped. Verified: unit tests show a watch event without a write runs `gh` once in total, and with no live watch a rewritten file lifts a rejection and runs `gh` again.

## 3. Check

- [x] 3.1 `timeout 600 npx turbo run build --filter=terminay-github...`, then in `extensions/github` `timeout 600 npm test` (bounded `node --test --test-force-exit --test-timeout=120000`). Verified: all pass, including the existing "file is read once" test.
- [x] 3.2 `timeout 600 npm run lint`, `timeout 600 npx biome check` on the new test file and `timeout 600 npm run typecheck --workspace terminay-github`. Verified: all exit 0 (formatting differences already on `main` in the touched files are left alone).
- [x] 3.3 `openspec validate gh-login-after-startup` and `openspec validate --all`. Verified: the change is valid (its only warning is the length of the requirement as it already stands on `main`), and `--all` reports no failure beyond those already on `main`.
