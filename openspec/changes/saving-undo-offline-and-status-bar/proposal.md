## Why

The screens were rebuilt from the design system one by one, and each rebuild left out the rules that change what the app does, not how it looks: asking before every deletion (rule 32), a Save button on simple settings (rule 33), buttons that are off until a form is right (rule 34), lists that go blank when the server cannot be reached (rule 44), a status bar nobody can arrange (rule 54) and a lost connection that dims the whole workspace (rule 57). This change does those, where they fit.

## What Changes

- **Undo instead of asking (rule 32).** Deleting an automation, a recording, a custom shell profile or a bot's memory asks nothing: the thing leaves its list and a toast offers Undo for 10 seconds. The server is told when the toast goes, so Undo brings back the same thing with its history. A refused deletion puts it back and says why. Where no list can show the toast (the phone's Automations and Recordings pages, the Recordings window, a replay with no timeline open), deleting still asks.
- **Asking stays** for what cannot be held back: a bot and its container, a container, a file on disk, a device's access, a saved key or token, a trigger's memory, an MCP server and its saved values, uninstalling an extension, and every Reset.
- **Save as it changes (rule 33).** A bot's CPU, memory and process limits save a second after typing stops or when a field is left; Save limits is gone. The bot profile, the trigger and memory editors, tokens, macros and workflows keep their Save.
- **Buttons that always answer (rule 34).** Save name on a connection and Review in Import & Export are never off: pressed too early, they say what is missing and go there.
- **Keep what you have (rule 44).** Pull requests, issues, automations, bots and recordings keep what they loaded when a refresh fails, under a notice that says when it is from and offers Retry.
- **Say a lost connection (rule 57).** A session that reconnects on its own says "Offline since 12:04. Reconnecting." in a strip over the last line, with Try now. Nothing is dimmed or resized.
- **Arrange the status bar (rule 54).** The bar is a set of items: Terminal or file, Server load, Pixel, Devices, Space, Separator. Each person puts each one in the bar, in a popup at the end of the bar, or away, and orders them, in Settings › Appearance › Status Bar. It saves as it changes, per device, with Reset status bar. Nothing saved is today's bar.
- **Big things as pages (rule 56).** No change. Settings and the other management windows already fill the screen on a phone, are one of each kind and return focus when closed. They stay modal, as `in-page-windows` requires.
- The design system's toast says when it left without Undo, its lost strip takes a detail, `formatClock` writes a time of day, and the popup is exported.

## Capabilities

### New Capabilities

### Modified Capabilities
- `automations`: deleting an automation offers Undo; a failed refresh keeps the automations on show.
- `recording`: deleting a recording offers Undo; a failed refresh keeps the recordings on show.
- `shell-profiles-and-terminal-launch`: deleting a custom profile offers Undo.
- `terminay-bots`: deleting a memory offers Undo; limits save on their own; a failed refresh keeps the bots on show.
- `connections-and-client-hosts`: Save name always answers.
- `server-import-export`: Review always answers.
- `pull-requests-and-issues`: a failed refresh keeps the items on show.
- `terminal-stream-congestion-and-recovery`: a lost connection is said in a strip over the last line.
- `workspace-status-bar`: the bar is made of items each person arranges.
- `design-system`: the toast says when it left, the lost strip takes a detail, a clock time is written one way, and the popup is a shared part.

## Impact

- New: `src/shared/undoableRemovals.ts`, `src/shared/useUndoableRemovals.ts`, `src/shared/staleContent.ts`, `src/workspace/statusBarArrangement.ts`, `src/components/settings/StatusBarItemsSetting.tsx`, ADR-0158.
- Changed: the delete flows in `AutomationPanels.tsx`, `RecordingsWindow.tsx`, `ShellProfilesSettings.tsx` and `BotMemoriesPanel.tsx`; `BotEnvironmentSettings.tsx`; `SharedConnectionsRouteBody.tsx`; `ImportExportCategory.tsx`; the forge list controller and views; the automations and bots projections; the reconnecting surface in `src/web/main.tsx`; `WorkspaceStatusBar.tsx`, `App.tsx` and the settings store; `packages/design-system` (`Toast`, `LostStrip`, `formatClock`, `Popup`, kitchen sink).
- No server, protocol or Electron main-process change. A held removal is renderer state.
- Visible: "Delete automation", a profile's and a recording's "Delete" lose their "…" where they no longer ask. For up to 10 seconds after such a deletion, other windows and devices still show the thing, and a held automation can still run.
- This change stacks on `bots-on-design-system`, `home-and-automation-on-design-system` and `project-screens-on-design-system` and archives after them: it removes or modifies three requirements they add.
