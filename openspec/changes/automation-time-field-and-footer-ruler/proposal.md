## Why

In the automation editor, **At** shows `09:00 AM` while **Next runs** right below it says `Every day at 09:00`. One screen writes the same time two ways, and rule 45 asks for one. **Create automation** and **Cancel** also start one gutter to the right of the page title and the cards' labels, though rule 30 puts a button's fill on the ruler (issue #1336).

## What Changes

- **At** is written and typed on the 24-hour clock (`09:00`, `15:45`), the same on every device whatever its language or clock setting.
- **At** also takes a time without its leading zero or colon (`9:05`, `905`, `1545`), so it can be typed on a phone's number pad. It is tidied to `HH:MM` on leaving the field.
- Text that is not a time is refused on the field itself, when it is left and when the automation is saved. It never saves the last good time silently.
- While **At** holds text that is not a time, **Next runs** is not shown: it would promise runs at a time the person has just changed.
- The editor's Save starts on the page's ruler at every width, with Cancel after it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: **Schedule trigger** says how the editor shows and takes a time; **Automations screens are built from shared parts in cards** says where the editor's buttons start.

## Impact

- `src/workspace/automations/AutomationEditor.tsx`, `automationsModel.ts` and `automations.css`.
- Tests: `scripts/automations-model.test.mjs`, `e2e/automations-ui.spec.ts`. The shared-parts requirement gains a test, so it leaves `openspec/coverage-gaps.json`.
- No change to the protocol, the stored cron expression or the server.
