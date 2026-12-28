## 1. Keep the pull request when its status cannot be read

- [x] 1.1 Add a regression test (500, list and detail, a sibling keeping its checks; and a status request that never answers) marked `// @covers built-in-extensions: Gitea forge queries`; verify it fails on unchanged code
- [x] 1.2 Catch the combined status request on its own and give it a 5-second timeout in `extensions/gitea/src/forge.ts`; verify the new tests pass

## 2. Checks

- [x] 2.1 Verify the Gitea extension tests and typecheck, `node scripts/spec-coverage.mjs` and `openspec validate --all` pass
