## 1. Renderer

- [x] 1.1 `useCommandBarNavigation`: return from the window keydown listener before handling any key when the event is part of an IME composition, recognised by `isComposing` or `keyCode` 229, stopping immediate propagation but not the default action — verified by `scripts/command-bar-ime.test.mjs`
- [x] 1.2 Keep non-composition Enter, Escape, and arrow handling unchanged — verified by the positive controls in `scripts/command-bar-ime.test.mjs`

## 2. Verification

- [x] 2.1 Reproduce the bug on the unchanged code: the new test's composed Enter selects the highlighted command, composed Escape closes the bar, the composed arrows move the highlight, and the `keyCode` 229 case selects, while the non-composition control passes — verified by `node --test --test-force-exit --test-timeout=120000 scripts/command-bar-ime.test.mjs` failing four tests before the fix
- [x] 2.2 The same test passes after the fix — verified by the same command
- [x] 2.3 A composition key does not reach a handler behind the bar that runs after the bar's listener, while its default action is left alone — verified by the `isComposing`-only, Escape, and arrow cases in `scripts/command-bar-ime.test.mjs`
- [x] 2.4 Run the test where CI runs it — verified by `npm run smoke` (the IME tests appear in its output and the run exits 0)
- [x] 2.5 `npx tsc -p tsconfig.json --noEmit` and Biome pass, and `openspec validate command-bar-ignores-ime-composition --type change` is valid. `openspec validate --all` has the same sixteen failing changes on `origin/main` and this branch, none of them this change: add-terminay-bots, bot-browser-sandbox-under-apparmor, bot-sessions-remember-rules, compact-bot-tab-header, daemon-restart-keeps-terminals-usable, linked-folders, one-window-one-server, outbound-bot-triggers, phone-review-fixes, server-notification-manager, settings-server-rail, terminal-command-defaults, terminal-open-selected-path, terminals-survive-restart, unified-settings-window, whats-new-home-section
- [x] 2.6 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified on `46e17ae2`: 30/30 success after rerunning the macOS packaged-smoke job

## 3. Archive

- [x] 3.1 After the pull request is merged, sync the delta into the main spec and archive the change in its own pull request — verified by `openspec validate --all --archived`: this archived change validates; the command still reports the same 18 unrelated pre-existing archive failures