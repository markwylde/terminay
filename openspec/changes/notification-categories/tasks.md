## 1. Approve the design

- [x] 1.1 Get markwylde's answers to the design's open questions, and fold them into every artifact. Verified by `openspec validate notification-categories`.
- [x] 1.2 Have the proposal reviewed, and fold in the findings. Verified by the same command.

## 2. Reproduce

- [x] 2.1 `e2e/notification-rows.spec.ts` draws every notification the app raises and asserts one height, the shared component and a category icon. Verified by it failing on unchanged code; output in `evidence/reproduction.md`.

## 3. Category on the record

- [x] 3.1 Add `category` to the server's records: from kind for activity, again when the kind changes, bot for a bot's, and the sender's choice in `send`. Verified by `notification-manager.test.mjs` and `notification-bot-records.test.mjs`.
- [x] 3.2 Carry it through the client store, deriving it when missing, unknown or malformed. Verified by `packages/client-core/test/notifications.test.mjs`.
- [x] 3.3 Add `category` to `send_notification` (control parser, schema, description, approval details) and to `list_notifications`' result. Verified by `notification-tools.test.mjs` and `stdio-notifications.test.mjs`, tagged `mcp-server: A sent notification's category`.
- [x] 3.4 Require `category` on every list item: published, bot, upgrade, saved file, and the fallback for a server that publishes nothing. Verified by the typecheck and `scripts/published-notifications.test.mjs`.

## 4. One row

- [x] 4.1 Add `NotificationRow`, with its kitchen sink entry showing every category. Verified by `e2e/design-system.spec.ts`, including the edge check, tagged `design-system: Notification categories`.
- [x] 4.2 Draw the header list, phone sheet and Home widget with it, and delete the old row styles. Verified by `e2e/notification-rows.spec.ts` passing, with every category in its fixture.
- [ ] 4.3 Add **More** with **Show all text**, **Show less** and the saved-file actions. Verified by E2E on the header list, phone sheet and Home widget, including that Escape closes only the menu.
- [x] 4.4 Move existing tests to the new row: bots, server-upgrade, terminal, terminal-signals and compact-notifications E2E specs, `notifications-control.test.mjs` and `server-upgrade-ui.test.mjs`. Verified by them passing.

## 5. Document

- [x] 5.1 Write rule 65 in `packages/design-system/rules/7-notifications.md`, draw it in the visual guide, name the exception in rule 47 and the guide's list, and update the counts in the README, AGENTS.md and both copies of the UI skill. Verified by `rules.test.mjs`, tagged `design-system: Notifications have a written rule`, including that the rule lists every category.

## 6. Check

- [x] 6.1 Sync the deltas to `openspec/specs/`. Verified by `node scripts/spec-coverage.mjs` and `openspec validate --all`.
- [ ] 6.2 Lint, typecheck, unit tests and `npm run check:ui` pass.
- [ ] 6.3 Screenshots of each category at 1280 and 390 wide, light and dark, before and after. Verified by looking at them in the pull request.
