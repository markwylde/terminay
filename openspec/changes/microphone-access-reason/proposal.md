## Why

Settings › AI looks broken before microphone access is granted (#1340). The Microphone row says "Microphone access has not been granted yet." in red and draws a red border around a choice nobody can use, though nothing has gone wrong. **Allow access**, the fix, sits loose in a second row beside **Refresh**. Rule 9 asks for the opposite: dim the control, keep the reason undimmed at its normal contrast, and say how to fix it.

## What Changes

- The shared `Choice` can be off for a stated reason. The reason takes the place of the help at the help's own contrast, the label and box are dimmed, and the choice is never drawn or announced as an error.
- A shared field's note can hold one action beside its words, so the fix sits with the reason.
- The Microphone setting uses both. Without access it gives its reason and how to fix it, with **Allow access** beside it and no Refresh. Once access is allowed, **Refresh** sits beside the help.
- A blocked, missing, busy or unreachable microphone each gets its own reason instead of the browser's raw error text.
- Microphones the browser lists without names no longer count as access, and Refresh no longer switches the row off while it looks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: new requirements "A choice that cannot be used keeps its reason readable" and "A field's note can hold the action that goes with it".
- `dictation`: new requirement "The Microphone setting says why it is off and offers access".

## Impact

- `packages/design-system/src/fields.tsx`, `styles.css`, a kitchen sink entry and `test/fields.test.mjs`.
- `src/components/SettingsWindow.tsx` and a small model beside it, `src/components/settings/microphoneAccess.ts`, with its unit test, run by `test:workspace-models` in `package.json`. `DictationMicrophonePermissionStatus` in `src/types/terminay.ts` goes: nothing else uses it.
- `e2e/settings-microphone.spec.ts`.
- `openspec/specs/design-system/spec.md` and `openspec/specs/dictation/spec.md`, synced in this pull request.
- No server, protocol, permission-policy or Electron change. On Desktop the host refuses microphones to the Settings window (ADR-0196), so Allow access there ends at the blocked reason, as it does today. Changing that policy is a security decision of its own.
