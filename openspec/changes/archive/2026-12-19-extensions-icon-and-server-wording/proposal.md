## Why

In a server's Settings sidebar, **Extensions** has an empty circle where its icon should be, so the icon looks missing. On its install page the server's label is pasted into the text as it is, so the page reads "They run on This server and can access…" and "Upload a .tgz package (maximum 12 MiB) to This server." (#1332).

## What Changes

- The Extensions category has an icon of its own, a puzzle piece drawn like its neighbours.
- Every Settings category has its own icon, and a test fails when one is left with the fallback circle.
- Where Extensions wording uses the generic label "This server" inside a sentence, it is written "this server". This covers the two sentences in the issue, the package review, the **Install on this server** and **Update on this server** buttons, the "was installed on" and "was updated on" messages and the "Working on" message.
- Any other label a server reports is written exactly as it is.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: adds "Every Settings category has its own icon".
- `extension-platform`: adds "Extensions wording names the server in a sentence".

## Impact

- `src/components/settings/categoryIcons.tsx`, `src/components/ExtensionManager.tsx` and `src/components/ExtensionSettingsSection.tsx`.
- `src/components/settings/settingsPlaces.ts` exports its list of categories that are not settings fields, for the icon test.
- Tests: `scripts/extension-manager-harness-switches.test.mjs`, a new `scripts/settings-category-icons.test.mjs` (listed in `package.json`) and `e2e/settings.spec.ts`.
- The label a server sends (`authorityLabel`), the protocol, and stored state are unchanged.
