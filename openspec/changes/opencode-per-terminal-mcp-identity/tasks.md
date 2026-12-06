## 1. Reproduce

- [x] 1.1 Add a fake `opencode` fixture that emulates opencode 2.4's shared service (without `--standalone`, every run uses the control token of the first run) and an E2E in `e2e/shell-integration.spec.ts`: two opencode terminals, each with its own workflow, each read their own workflow. Run it on unchanged code through `npm run test:e2e` and record that it fails because the second terminal reads the first terminal's workflow.
- [x] 1.2 Add cases to `extensions/builtin-agents/test/mcp-install-opencode.test.mjs` for a persisted token. Run on unchanged code and record that they fail.

## 2. Command default exceptions

- [x] 2.1 `packages/extension-api`: add `exceptFirstArguments` to an applying resolution, `isTerminalCommandDefaultExceptions`, a limit in `EXTENSION_LIMITS`, and validation (only with args). Verified by new cases in the package tests.
- [x] 2.2 `packages/server-core`: keep exceptions in the registry, encode them in `TERMINAY_COMMAND_DEFAULTS` as GS-prefixed fields, decode them, and honour them in the bash, zsh, fish and PowerShell scripts. Verified by new cases in `test/command-defaults.test.mjs` and `test/shell-integration.test.mjs` that run real bash and zsh (fish and PowerShell where installed).

## 3. Built-in agents

- [x] 3.1 Teach the locator `opencode`, including `~/.opencode/bin`. Verified by a new case in `test/chat-locate.test.mjs`.
- [x] 3.2 Add `createOpenCodeCommandDefault`: probe `--help` with a throwaway home, parse `--standalone` and the subcommands, cache by file identity; register it; declare `com.terminay.builtin-agents/opencode-standalone` for `opencode` with no harness. Update the manifest-shape assertions. Verified by new cases in `test/command-defaults.test.mjs`, including that a probe writes nothing under the given home.
- [x] 3.3 In `src/mcp/openCode.ts`, never write `TERMINAY_CONTROL_TOKEN`/`TERMINAY_CONTROL_SOCKET`, report a persisted one as changed (key presence, both layouts), and remove it on install and replace, succeeding with a review message for `mcp.servers`. Verified by the 1.2 cases plus servers-layout status, replace and preserved-environment cases.

## 4. Verification

- [x] 4.1 The 1.1 E2E and the other shell-integration specs pass through `npm run test:e2e`. Before/after output recorded in the PR under "Reproduction".
- [x] 4.2 Lint, typecheck, bounded `node --test` for `packages/extension-api`, `packages/server-core` (command defaults and shell integration) and `extensions/builtin-agents`, and `npm run test:packed --workspace terminay-builtin-agents`, all pass.
- [x] 4.3 Against the real opencode 2.4.2 on the development server: the default resolves to `--standalone` with the expected exceptions, and the probe leaves `~/.config/opencode` untouched.

## 5. Records

- [x] 5.1 ADR-0183, superseding ADR-0124, written and indexed in `openspec/adr/README.md`. Verified by reading the index row and `openspec validate opencode-per-terminal-mcp-identity`.
