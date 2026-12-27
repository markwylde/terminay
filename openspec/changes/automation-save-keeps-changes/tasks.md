# Tasks

## 1. Editor save

- [x] 1.1 Reproduce with `e2e/automation-save-conflict.spec.ts` through `npm run test:e2e`. Verify: it fails on unchanged code because the old command is written back.
- [x] 1.2 Add `saveAutomation` to `automationsModel.ts`, tested by `automationSave.test.ts` (listed in `test:workspace-models`, tagged `@covers`). Verify: bounded `node --test` passes.
- [x] 1.3 Save from the opened revision in the editor panel and show the notice with Load newer copy. Verify: the E2E from 1.1 and `e2e/automations-ui.spec.ts` pass.
- [x] 1.4 Sync the delta into `openspec/specs/automations/spec.md` (archive with `--skip-specs`). Verify: `node scripts/spec-coverage.mjs` and `openspec validate --all` pass.
- [ ] 1.5 Verify: `npm run lint`, `npm run check:ui` and pull-request CI pass.
