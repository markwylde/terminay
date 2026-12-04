## Why

After the on-device dictation engine finishes installing, Settings can jump back to "installing 40%" and stay there, so the user is told setup is still running when it has finished or failed. A runtime-status poll sent while the install was running can answer after the install's own final answer, and Settings shows whichever answer arrived last. The poll also keeps asking the server every 500 ms after Settings closes, until the install request returns.

## What Changes

- Once the install request has answered, Settings shows its final status (ready or error) and ignores any status poll that answers afterwards. Polls during setup still update progress.
- Settings stops polling the runtime status when the page closes or moves to another server mid-install, and that install no longer updates the page.
- An E2E spec (`e2e/settings-dictation-install.spec.ts`) renders the real Settings window against a fake server that controls the order in which the install and the polls answer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dictation`: adds a requirement that Parakeet setup ends on the install's own answer, and that polling ends when setup ends or Settings closes.

## Impact

- `src/components/SettingsWindow.tsx` (`installParakeet`).
- New `e2e/settings-dictation-install.spec.ts` and its fixture page under `e2e/fixtures/`.
- No protocol, server or privileged-boundary change.
