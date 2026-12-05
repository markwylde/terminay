## Why

After the on-device dictation engine finishes installing, Settings can jump back to "installing 40%" and stay there, so the user is told setup is still running when it has finished or failed. A runtime-status poll sent while the install was running can answer after the install's own final answer, and Settings shows whichever answer arrived last. The poll also keeps asking the server every 500 ms after Settings closes, until the install request returns.

## What Changes

- Once the install request has answered, Settings shows its final status (ready or error) and ignores any status poll that answers afterwards. Polls during setup still update progress, one at a time and in order.
- Settings stops polling the runtime status when the page closes or moves to another server mid-install, and nothing still in flight for that server updates the page. Returning to a server that still reports setup running does not offer a second install.
- The page's first status load for a server no longer overwrites an install's status when it answers late.
- An E2E spec (`e2e/settings-dictation-install.spec.ts`) renders the real Settings window against a fake server that controls the order in which the install and the polls answer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dictation`: "Parakeet installation and setup progress" states that the install's own answer is the status Settings keeps, and that polling ends with setup or when Settings closes or leaves the server.

## Impact

- `src/components/SettingsWindow.tsx` (`installParakeet`).
- New `e2e/settings-dictation-install.spec.ts` and its fixture page under `e2e/fixtures/`.
- No protocol, server or privileged-boundary change.
