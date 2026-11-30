## Why

Settings itself is built from the design system, but the categories with their own bodies were left as they were. Shell profiles, connected MCP servers, extensions, updates, macros, workflows, import and export, Remote Access and Servers still drew their own rows, selects, buttons and status marks, and some put text on the bare page. Settings therefore looked like two products, and these bodies broke the written UI rules the rest of Settings now keeps.

## What Changes

- Every Settings category is built from the shared parts in the card style: each group's name above one card, a line between rows, the control at the end of the row from 600px, and a band to both edges on a phone. No label, help or empty message sits on the bare page.
- Selects are the shared choice, on/off settings are switch rows, text is the shared field, and buttons, menus, empty states, banners and status marks are the shared ones.
- Collections (macros, workflows, extensions, servers, Remote Access) keep a list beside the open item. The list is made of shared rows.
- Destructive actions ask first through the shared confirmation, naming the thing and the consequence: deleting a shell profile, macro, workflow or transcription key, resetting shell profiles or macros, removing a connected server, uninstalling an extension, revoking a device, resetting the server identity.
- Rarely used actions move into a row's More menu: move and delete on a shell profile, disable and remove on a connected server, rename and remove on a macro or workflow category.
- The design system gains a card part for content that is not a field, search as the first row of a card, an empty state inside a card, and fields that stack while the card's pane is narrow.

## Capabilities

### New Capabilities

### Modified Capabilities
- `design-system`: cards hold free content, search and empty states, and stack their fields in a narrow pane.
- `settings-shortcuts-and-desktop-integration`: every Settings category is built from shared parts in cards, and destructive actions in Settings ask first.

## Impact

- `src/components/SettingsWindow.tsx`, `ShellProfilesSettings.tsx`, `ConnectedMcpServersSettings.tsx`, `ExtensionManager.tsx`, `ExtensionSettingsSection.tsx`, `ForgeSettings.tsx`, `src/components/settings/*`, `src/components/macros/*`, `src/shared/SharedSettingsRouteBody.tsx`, `SharedConnectionsRouteBody.tsx`, `SharedMacroLibraryPane.tsx`, `RemoteExposurePanel.tsx`, `src/settings.css`; `packages/design-system` (styles, `CardPart`, kitchen sink).
- E2E specs and source tests that drove the old markup now use roles and names.
- `scripts/ui-adherence/counts.json`: native selects, raw colours, window breakpoints and raw layers fall.
- Visible: labels are sentence case, a connected server's state is a status mark with its sentence, shell profile "Advanced launch options" are always shown, and the actions listed above ask before they act.
