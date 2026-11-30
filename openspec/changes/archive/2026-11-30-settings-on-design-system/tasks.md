## 1. Design system

- [x] 1.1 Light palette under the system's light setting, with stray colours moved to tokens. Verified by the contrast tests in `e2e/design-system.spec.ts`.
- [x] 1.2 Sidebar page count and stand-in pane, search hint, range on number fields, each with a kitchen-sink entry. Verified by the package tests and the kitchen-sink spec.

## 2. Settings

- [x] 2.1 Shell from `SidebarPage` and `PageHeader`; save status, reset and the failed-save banner in the header. Verified by `e2e/settings.spec.ts` and `e2e/settings-visual.spec.ts`.
- [x] 2.2 Ordinary settings from `SwitchRow`, `Choice`, `Field`, `Section`, `Button`; dead CSS and the local switch removed. Verified by the Settings specs and `npm run check:ui`.
- [x] 2.3 Confirmation before deleting the stored OpenAI key. Verified by the Settings spec.

## 3. Tests and proof

- [x] 3.1 `e2e/support/settings.ts` helpers and the specs that drive Settings. Verified by the E2E shards.
- [x] 3.2 Phone and desktop screenshots, before and after, light and dark. Verified by the pull request.
- [x] 3.3 Lint, typecheck, `openspec validate`, every Gitea status green. Verified by the commit status.
