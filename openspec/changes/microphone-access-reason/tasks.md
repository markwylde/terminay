## 1. Reproduce

- [x] 1.1 `e2e/settings-microphone.spec.ts`: before access, at 1280 and 390px in light and dark, the reason is not red or dimmed, the disabled choice has no error border, invalid state or alert, the reason says how to fix it, and Allow access is in the same note with no Refresh. Verify: it fails on unchanged code through `npm run test:e2e`, for the reasons in #1340; output kept for the PR.

## 2. Shared parts

- [x] 2.1 `fields.tsx` and `styles.css`: `Choice.off` takes a reason, notes take one `action`, `aria-describedby` points at the words only, `aria-disabled` stays a boolean. Verify: new cases in `packages/design-system/test/fields.test.mjs` for a reason, a reason with an error, off with no reason, an action on `Choice` and `Field`, `retry`, and an error on a usable choice.
- [x] 2.2 Kitchen sink: a choice that is off with its fix. Verify: a case in `e2e/design-system.spec.ts`, tagged `@covers` both design-system requirements, checks colours, borders, that the choice does not open, the keyboard, a busy action, the 44px touch height and wrapping at 320px.

## 3. The Microphone setting

- [x] 3.1 `src/components/settings/microphoneAccess.ts` and its unit test, listed in `test:workspace-models` in `package.json`. Verify: the test covers every state and unnamed microphones.
- [x] 3.2 `SettingsWindow.tsx`: use the model, `off` and `action`; remove the loose `Actions` row; look once when Settings opens, whichever server is connected. Verify: 1.1 passes, and further cases pass for unnamed, blocked, missing, in use, allowed, Refresh while looking and with none left, a chosen microphone that is gone, access taken away, a saved microphone without access, and an unreachable page.

## 4. Check

- [x] 4.1 Sync both delta specs into `openspec/specs/`. Verify: `node scripts/spec-coverage.mjs` passes with the new tags.
- [x] 4.2 `npm run lint`, `npm run typecheck:workspaces`, `npx tsc --noEmit`, `npm run check:ui`, `npm run test:ui-adherence`, `npm run test:workspace-models`, `npx turbo run test:ci --filter=@terminay/design-system`, `openspec validate --all`. Verify: all pass.
- [ ] 4.3 Screenshots of the Microphone row at 1280 and 390px, before and after, in the pull request. Verify: they render inline.
