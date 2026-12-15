## 1. Reproduce

- [x] 1.1 Add `scripts/ime-composition-keys.test.mjs` and `scripts/ime-composition-keys-harness.tsx` for the automation editor, start chooser search and Compact Switcher folder picker, and tests in `scripts/bots-ui.test.mjs` for the trigger editor, message editor, bookmark dialog, New bot dialog and thread panel. Each sends a composing key, then an ordinary one — verified by all eight failing on the unchanged code, each because the composing key saved, opened, chose, moved or closed

## 2. Shared helper

- [x] 2.1 Add `isImeComposing(event)` in `packages/design-system/src/keys.ts`, exported from the package index, taking a DOM or React keyboard event and returning true for `isComposing` or keyCode 229 — verified by `packages/design-system/test/keys.test.mjs` (standard flag alone, 229 alone, neither, React event)

## 3. Handlers

- [x] 3.1 Return early on a composing key in `AutomationEditor`, `BotTriggerEditor`, the `ProjectStartChooser` recent search and its `moveFocus` arrows, the `CompactSwitcher` `FolderPicker` (Enter and arrows), `BotChat`'s message-edit Escape, `BotBookmarkDialog`, `NewBotDialog` and `BotThreadPanel` — verified by the tests from 1.1 passing, their non-composing halves included
- [x] 3.2 Return early on a composing key in the adjacent Escape paths: `BotTriggersPanel`'s window listener and `CompactEdgeDrawer`'s capture listener — verified by composing-Escape tests for the trigger editor and the folder picker inside the drawer
- [x] 3.3 Design system: `Search`'s Escape, the searchable `Choice` search box's Enter, Escape and ArrowDown, and `Popup`'s Escape leave composing keys alone. `Search` and `Popup` check before their caller's `onKeyDown` and stop a composing key there without preventing its default. `Composer` uses the helper — verified by composing tests for `Search` (with a caller's handler and a layer behind) and a searchable `Choice` in `scripts/ime-composition-keys.test.mjs`
- [x] 3.4 Move the existing checks in `CommandBar`, `WorkspaceStatusBar`, `RootFolderBrowser` and `BotComposer` to `isImeComposing`, keeping the Command Bar's propagation stop — verified by `scripts/command-bar-ime.test.mjs` and a 229-only Enter added to the bot composer's composing-Enter test in `scripts/bots-ui.test.mjs`

## 4. Tests

- [x] 4.1 Send the two signals as separate keydowns (`isComposing` with the real keyCode; keyCode 229 alone), assert each composing key was not `defaultPrevented`, cover ArrowUp in the folder picker and the automation command field, and add a composing Escape in the bookmark dialog opened over a thread that closes neither — verified by the tests failing if the helper read only one signal
- [x] 4.2 Add the new suite to `test:scripts:browser` — verified by `node --test --test-force-exit --test-timeout=120000 scripts/script-test-reachability.test.mjs` passing
- [x] 4.3 Tag every new browser test with `// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition`, and sync the delta into `openspec/specs/settings-shortcuts-and-desktop-integration/spec.md` in this pull request — verified by `node scripts/spec-coverage.mjs` passing

## 5. Verification

- [x] 5.1 Lint, typecheck and the affected suites pass — verified by `npm run lint`, `npx tsc -p tsconfig.json --noEmit`, the design-system package's `npm test`, `scripts/ime-composition-keys.test.mjs`, `npm run test:bots-ui`, `scripts/command-bar-ime.test.mjs`, and `openspec validate --all` showing no new failures against `origin/main`
- [ ] 5.2 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by reading them back from Gitea for the head SHA

## 6. Archive

- [ ] 6.1 After the pull request is merged, archive the change in its own pull request — verified by `openspec validate --all --archived` showing this change valid
