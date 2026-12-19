## 1. Reproduce

- [x] 1.1 Add `e2e/connection-status-words.spec.ts`: on a fresh local workspace at 1280px, the button name does not say Offline while the menu says Connected and says not exposed; a badge, if shown, is explained by a titled warning in the menu whose title is in the button name; no capability id in the menu; the status bar remote item is not red, shows no label, and its tooltip and accessible name say **Remote access, not exposed**; screenshots at 1280 and 390 (the workspace has one dark appearance, rule 2). Verify: `npm run test:e2e -- e2e/connection-status-words.spec.ts` fails on unchanged code for the reasons in #1329, output recorded.

## 2. Header button and menu

- [x] 2.1 `RemoteAccessConnectionMenu.tsx`: accessible name and tooltip (server label, exposed / not exposed from status and an `isDesktopLocal` prop, as the status bar decides, count, warning title); badge only while stopped with an issue, error or failed action; an error while running shown as a diagnostic; titled warning block (`role="note"`, `data-connection-warning`, `!` mark, **Remote access unavailable**, reason, full-contrast tokens); untitled diagnostic only for a different message. Verify: `scripts/server-upgrade-ui.test.mjs` cases for the name, the warning block and no warning while healthy pass under bounded `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types`, and E2E 1.1 passes.
- [x] 2.2 `src/workspace/featureNames.ts` + `featureNames.test.ts` (`// @covers connections-and-client-hosts: Connection diagnostics in the menu`; every capability named, one / two / many / unknown phrasing); `ConnectionsControl.describeConnection`, `projectTabComposition` and `serverUpgradeModel` use it for degraded and capability-incompatible connections; add the test to `npm run smoke`. Verify: `npx turbo run build --filter=@terminay/protocol` then bounded `node --test ... --experimental-strip-types src/workspace/featureNames.test.ts` passes.
- [x] 2.3 Update `e2e/electron-connection-manager.spec.ts`, `scripts/workspace-status-bar.test.mjs` and `scripts/server-upgrade-ui.test.mjs` to the new accessible name. Verify: the two scripts pass under bounded `node --test`; the E2E passes through `npm run test:e2e`.

## 3. Status bar

- [x] 3.1 `workspaceStatusBarModel.ts`: `not-exposed` tone with no visible label on the Desktop Local server; the words are in the tooltip and accessible name, and shown in the popup; tests updated. Verify: bounded `node --test --experimental-strip-types src/workspace/workspaceStatusBarModel.test.ts` passes.
- [x] 3.2 `App.css`: outlined `currentColor` dot for `not-exposed`, no red; menu warning styles on `--tds-*` tokens. Verify: `npm run check:ui` passes after `npm run check:ui -- --update` records the lower raw-colour count, and the E2E dot-colour assertion passes.

## 4. Verify

- [x] 4.1 Remove "Header server control presentation" from `openspec/coverage-gaps.json`; sync delta specs into `openspec/specs/` (the change is archived after merge in its own PR). Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 4.2 Verify: `npm run lint`, `npx tsc` (the app typecheck), `npm run typecheck:workspaces`, `npm run check:ui` and `npm run smoke` pass; E2E 1.1 and `e2e/electron-connection-manager.spec.ts` pass through `npm run test:e2e`, with before/after output and screenshots recorded for the PR.
- [ ] 4.3 Verify: every pull request commit status read back with `~/work/terminay-bin/pr-wait-ci.sh` is `success` or `skipped`.
