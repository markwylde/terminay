## 1. Keep the pull request when its status cannot be read

- [x] 1.1 Add a regression test (500, list and detail, a sibling keeping its checks; and status requests that never answer) marked `// @covers built-in-extensions: Gitea forge queries`; verify it fails on unchanged code
- [x] 1.2 Catch the combined status request on its own and give status reads a 5-second timeout and a shared 10-second deadline in `extensions/gitea/src/forge.ts`; verify the new tests pass

## 2. Checks

- [x] 2.1 Verify the Gitea extension tests and typecheck, `node scripts/spec-coverage.mjs` and `openspec validate --all` pass
