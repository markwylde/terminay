## 1. Renderer

- [ ] 1.1 `useCommandBarNavigation`: return from the window keydown listener before handling any key when the event is part of an IME composition, recognised by `isComposing`, a composing `nativeEvent`, or `keyCode` 229 — verified by `scripts/command-bar-ime.test.mjs`
- [ ] 1.2 Keep non-composition Enter, Escape, and arrow handling unchanged — verified by the positive controls in `scripts/command-bar-ime.test.mjs`

## 2. Verification

- [ ] 2.1 Reproduce the bug on the unchanged code: the new test's composed Enter selects the highlighted command and composed Escape closes the bar, while the non-composition control passes — verified by `node --test --test-force-exit --test-timeout=120000 scripts/command-bar-ime.test.mjs` failing three tests before the fix
- [ ] 2.2 The same test passes after the fix — verified by the same command
- [ ] 2.3 Run the test where CI runs it — verified by `npm run smoke`
- [ ] 2.4 `npm run typecheck`, Biome, and `openspec validate --all` pass
- [ ] 2.5 Every Gitea commit status on the pull request head SHA is `success` or `skipped`