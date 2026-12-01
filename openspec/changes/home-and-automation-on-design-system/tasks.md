## 1. Design system

- [x] 1.1 `Switch` for the end of a row that also opens, with a kitchen-sink entry. Verified by `e2e/design-system.spec.ts`.
- [x] 1.2 Column headings as wide as their card, with room for a row's control. Verified by `e2e/design-system.spec.ts`.

## 2. Screens

- [x] 2.1 Automations list, automation, run, editor, terminal page and missed-schedules notice. Verified by `e2e/automations-ui.spec.ts`, `e2e/automations.spec.ts` and `scripts/automations-model.test.mjs`.
- [x] 2.2 Home overview tiles, Home's empty state, notice and discard question. Verified by `e2e/home-overview.spec.ts` and `e2e/home-tabs.spec.ts`.
- [x] 2.3 Tabs dashboard in List, Board and Projects. Verified by `e2e/workspace-dashboard.spec.ts` and `e2e/dashboard-list-row-chips.spec.ts`.
- [x] 2.4 Workflows section, panel colours and confirmation buttons. Verified by `e2e/home-workflows.spec.ts`, `e2e/workflows.spec.ts` and `scripts/workflows-home-ui.test.mjs`.
- [x] 2.5 Recordings library, window and replay chrome. Verified by `e2e/recordings.spec.ts`.
- [x] 2.6 Compact switcher, section pages and sheets. Verified by the `e2e/compact-*.spec.ts` specs and `scripts/compact-switcher-ui.test.mjs`.
- [x] 2.7 What's New loading and failure. Verified by `e2e/whats-new.spec.ts`.
- [x] 2.8 Dead CSS and local components removed; counts recorded. Verified by `npm run check:ui` and `npm run test:ui-adherence`.

## 3. Tests and proof

- [x] 3.1 E2E specs and source-reading tests drive the new parts by role, name and data attribute. Verified by the Docker E2E batches.
- [x] 3.2 Phone and desktop screenshots of every view, before and after. Verified by the screenshots.
- [ ] 3.3 Lint, typecheck, `openspec validate`, every Gitea status green. Verified by the commit status.
