## Why

The interface says the same thing in different ways (#1342). Theme settings offer a "Custom colour" beside a "Default text color". **Show dashboard** opens the Home page called Tabs. **Show dashboard** and **Show workflows** sit beside bare **Recordings**, **Settings** and **Macros**. In Shortcuts, a command with no key reads "Disabled", as though the command itself were off.

## What Changes

- Interface text spells it "colour", as the design-system rules, the specs and most of the interface already do.
- A command that opens a page is called "Show" and that page's name: **Show tabs**, **Show workflows**, **Show recordings**, **Show settings**, **Show macros**, **Show remote access**, **Show extensions**, **Show import & export** and **Show performance log**. A command has one name wherever it is listed, so the Command bar's **Edit tab settings** and **Edit project settings** become **Edit active tab** and **Edit active project**, and a clash in Shortcuts names the other command instead of its id.
- **Show tabs** opens the Tabs page from every route. Its shortcut, its menu entries and its Command bar entry inside a project only selected Home, with whichever page was last in front. The browser's View menu sent a Ctrl+0 key press, which did nothing once the shortcut was changed; it now names the command.
- A command with no shortcut shows "Not set".
- The Tabs page's own controls no longer call it a dashboard.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: "Show Dashboard command" becomes "Show tabs command" and opens the Tabs page; "Command Bar contents" and "Management surface commands" use the new names; new requirements "Commands that open a page are named after it", "A command has one name" and "A command with no shortcut says Not set".
- `workspace-dashboard`: "Show workflows command" refers to **Show tabs**; the Tabs section names its controls Tabs; a quick action matches its command by what it does, not by name.
- `server-import-export`: the Command bar's entry is **Show import & export**.
- `design-system`: new requirement "Interface text uses one spelling of colour".

## Impact

- `src/keyboardShortcuts.ts`, `src/App.tsx`, `src/terminalSettings.ts`, `src/components/SettingsWindow.tsx`, `src/workspace/WorkspaceDashboard.tsx`, `src/web/ConnectedWebRendererWorkspace.tsx`, `electron/main.ts`.
- Shell profile and launch validation messages in `packages/client-core` and `packages/server-core`.
- Tests that name the old strings, and `scripts/probe-windows-desktop.mjs`.
- The open changes `one-window-one-server` and `unified-settings-window` repeat these commands, so their copies take the new names.
- "Management surface commands" also drops what is no longer so: a File menu and a separate connection window. Remote access is a Settings category.
- Rule 46 of the design system says how to spell it.
- Command ids, setting keys, stored shortcuts, protocol fields and MCP parameters keep their names. No saved setting changes.
