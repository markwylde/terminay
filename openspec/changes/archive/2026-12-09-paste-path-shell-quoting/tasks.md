## 1. Reproduce

- [x] 1.1 Add `src/components/terminalPathQuoting.test.ts`, which models cmd.exe (MSVC argv, including backslash-before-quote rules) and PowerShell argument parsing and asserts a quoted path is one argument; run it on unchanged code and record the failure. Verified by the failing output kept for the PR's Reproduction section.

## 2. Shared quoting in `@terminay/protocol`

- [x] 2.1 Add `packages/protocol/src/terminalPathQuoting.ts` (`TerminalPathQuoting`, `TERMINAL_PATH_QUOTINGS`, `isTerminalPathQuoting`, `terminalPathQuotingForShell`, `quoteTerminalPath`) and export it from the package index. Verified by `packages/protocol` tests for each quoting: spaces, apostrophes, curly quotes, fish backslashes, cmd trailing backslash and drive root, cmd `"`/control-character removal, empty paths, and Windows/POSIX executable paths with mixed case and `.exe`.

## 3. Server determines and reports the quoting

- [x] 3.1 Compute `pathQuoting` in the terminal service from the resolved launch's spawned shell and arguments (WSL: the shell named by `--exec` or `-e`, else `posix`), for resolved and unresolved creation alike, and carry it on the session snapshot and its `launch`. Verified by `packages/server-core/test/terminal-path-quoting.test.mjs` for `cmd.exe`, `pwsh`, `powershell.exe`, `fish`, `zsh`, and WSL with and without a shell.
- [x] 3.2 Return the session's quoting from `terminal.attach` (beside `degraded`), `terminal.create` and `terminal.list`. Verified by the attach and list case in `terminal-path-quoting.test.mjs`.
- [x] 3.3 On adoption from a session holder, classify the holder's reported shell, using the persisted launch's quoting only behind the WSL launcher. Verified by `session-holder-restore.test.mjs` (an adopted `cmd.exe` session reports `cmd`) and the adoption precedence case in `terminal-path-quoting.test.mjs`.
- [x] 3.4 Accept optional `pathQuoting` (known names kept, any other dropped) in `workspace.ts` `validateLaunchMetadata` and the `TerminalLaunchMetadata` type so routes that persist launch keep it. Verified by the workspace case in `terminal-path-quoting.test.mjs` that keeps a valid value and drops an unknown one; the automation executor records it in the launch it persists (automation tests).

## 4. Clients use it

- [x] 4.1 client-core: add `pathQuoting` to `TerminalAttachResult`, the attachment and `TerminalPanelAttachment`; a missing or unknown value reads as `posix` and never fails validation. Verified by `packages/client-core/test/terminal-client.test.mjs`.
- [x] 4.2 Make `escapeTerminalPathForShell(path, quoting = 'posix')`, `getTerminalDropText`, the explorer-path drop, `uploadTerminalDropFiles`, and the browser and Desktop upload pastes take the quoting and use `quoteTerminalPath`. Verified by the reproduction test passing and drop/paste helper tests with non-POSIX quoting.
- [x] 4.3 In `TerminalPanel.tsx`, keep the latest attach result's quoting in a ref and pass it, read at insert time, to every path insert including the Desktop Local paste. Verified by typecheck and the helper tests above.
- [x] 4.4 Add `pathQuoting` to `readTerminalClipboard` across `src/host/nativeActions.ts`, `src/vite-env.d.ts`, `electron/serverUiPreload.ts`, `electron/serverUiHostContract.ts`, `electron/serverUiHost.ts` and `electron/main.ts`; validate with `isTerminalPathQuoting` (else `posix`) and replace `shellEscapePath` with `quoteTerminalPath` for copied files and clipboard images. Verified by typecheck, the protocol test of `terminalPathQuotingOrPosix`, and `scripts/security-privilege-boundary.test.mjs`, which asserts the IPC handler narrows the value and `main.ts` quotes copied files and clipboard images with it.

## 5. Checks

- [x] 5.1 Register every new test file in the `package.json` scripts CI runs (`smoke` / `test:workspace-models` / the package's own test script). Verified by grepping the scripts: the protocol, server-core and client-core tests run through their packages' `test/*.test.mjs` globs, `src/components/terminalPathQuoting.test.ts` is in `smoke`, and `scripts/security-privilege-boundary.test.mjs` is in `test:security-boundaries`.
- [x] 5.2 Build workspace dependencies (`npx turbo run build --filter=@terminay/protocol... --filter=@terminay/server-core... --filter=@terminay/client-core...`), then run `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:workspaces`, `npm run check:boundaries`, the affected bounded `node --test --test-force-exit --test-timeout=120000` suites, and `npm run build:app`. Verified by their output.
- [x] 5.3 `openspec validate paste-path-shell-quoting` passes and `openspec validate --all` reports no failure in this change (other active changes already fail on main). Verified by their output.
