## 1. Renderer

- [x] 1.1 `useCommandBarNavigation`: return from the window keydown listener before handling any key when the event is part of an IME composition, recognised by `isComposing`, a composing `nativeEvent`, or `keyCode` 229 — verified by `scripts/command-bar-ime.test.mjs`
- [x] 1.2 Keep non-composition Enter, Escape, and arrow handling unchanged — verified by the positive controls in `scripts/command-bar-ime.test.mjs`

## 2. Verification

- [x] 2.1 Reproduce the bug on the unchanged code: the new test's composed Enter selects the highlighted command and composed Escape closes the bar, while the non-composition control passes — verified by `node --test --test-force-exit --test-timeout=120000 scripts/command-bar-ime.test.mjs` failing three tests before the fix
- [x] 2.2 The same test passes after the fix — verified by the same command
- [x] 2.3 Run the test where CI runs it — verified by `npm run smoke` (the IME tests appear in its output and the run exits 0)
- [x] 2.4 `npx tsc -p tsconfig.json --noEmit`, Biome, and `openspec validate command-bar-ignores-ime-composition --type change` pass for the changed files. `openspec validate --all` still reports the same sixteen unrelated failing changes it did before this branch.
- [ ] 2.5 Every Gitea commit status on the pull request head SHA is `success` or `skipped`