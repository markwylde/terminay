## Why

Settings › Servers, Macros, Workflows and Extensions each put a list column and a detail column beside the Settings sidebar, so the window has three panes (#1327). Design-system rule 22 says Settings has no third pane: something opened inside a section replaces that section, with a back link. With nothing to list, both columns say so (Servers: "Servers this computer connects to appear here." and "No saved servers yet…"; Workflows: "No workflows yet." twice), where rule 42 asks for one whole-page empty state with no panes. The add actions (New macro, New workflow, Add server…) float at the top of the list column instead of in the page header, where actions go, and Install extension… is a list row.

## What Changes

- A Settings collection category shows one level at a time at every width: its list fills the section; opening an item replaces the list with the item, titled in the page header with a back link that names the category.
- Entering a collection category from the sidebar shows its list, not an item.
- An empty collection shows one empty state as the whole section, with no list column and no detail.
- The add action (Add server…, New macro, New workflow, Install extension…) sits in the page header while the list is shown. An opened item's own controls (Save, Discard) sit in the page header while it is shown.
- The list column's own header band and the detail's header band are removed; the page header is the one header.
- **BREAKING** (layout contract): ADR-0075's "sidebar, list column, and detail" presentation is superseded.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: "Every Settings category is built from shared parts in cards" no longer keeps a collection's list beside its open item; a new requirement states how a collection opens one level at a time, its single empty state, and where its actions sit.
- `terminal-workflows`: "Workflows library in Settings" is presented as a list that opens a template in its place, not as a list column and a detail editor.
- `extension-platform`: "Extensions section content" lists the extensions with their state; an extension's card and the install page open from it.

## Impact

- `src/shared/SharedSettingsRouteBody.tsx` (the shell, `SettingsCategoryParts`, `SettingsListColumn`) and `src/settings.css`.
- Category modules: `src/components/settings/MacrosCategory.tsx`, `src/shared/SharedMacroLibraryPane.tsx` (row marks), `src/components/settings/WorkflowsCategory.tsx`, `src/shared/SharedConnectionsRouteBody.tsx` (Servers), `src/components/ExtensionSettingsSection.tsx`, and their wiring in `src/components/SettingsWindow.tsx`.
- E2E: new `e2e/settings-collections.spec.ts`; existing specs that assumed side-by-side columns or the Install extension… row (`settings`, `macros`, `in-page-windows`, `shared-auxiliary-routes`, the forge and agent-feed specs) and the `e2e/fixtures/` harnesses.
- No change to data, IPC, servers, or security boundaries.
