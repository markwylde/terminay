## 1. Extension API and registry

- [x] 1.1 `commandEnvironment` in the resolution and validation; API 3.11 everywhere it is pinned (package.json, constants, fixtures, README, version tests, builtin-agents, package-lock)
- [x] 1.2 Registry and `TERMINAY_COMMAND_DEFAULTS` encoding; `packages/server-core/test/command-defaults.test.mjs`

## 2. Shells and launchers

- [x] 2.1 bash, zsh, fish and PowerShell functions; `packages/server-core/test/shell-integration.test.mjs`
- [x] 2.2 Launcher command line; launcher tests in `packages/server-core/test`

## 3. Codex

- [x] 3.1 Report it from the Codex command default; `extensions/builtin-agents/test/command-defaults.test.mjs`
- [x] 3.2 Turn the reproduction into a test through the default and a real integrated shell
- [x] 3.3 With the installed Codex and Xvfb, confirm a selection in an integrated shell writes `ESC ] 52` to the PTY

## 4. Verify

- [x] 4.1 `node --test --test-force-exit --test-timeout=120000` on the files above, lint and typecheck
- [x] 4.2 `@covers` tags, `node scripts/spec-coverage.mjs`, `openspec validate --all`
