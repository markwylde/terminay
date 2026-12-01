## Why

Settings, the bots screens, Home and Automations are built from the design system and look like one product. The screens beside a project's terminals were not: the file and folder viewers, the Changes and Agents panes, Pull Requests and Issues, the start chooser and the dialogs and strips around a terminal each drew their own headers, buttons, selects, notices and empty states, with their own colours and their own words for the same status.

## What Changes

- Pull Requests and Issues: the Home section is a page whose header carries the count and Refresh. The filters are one card; each repository is a named card of rows that keep their state mark, labels, checks and worktree chips. A pull request or issue is named cards: its facts, its checks in the shared status words, its actions, its description and comments. Review with agent and Start work are cards of shared fields whose button always answers.
- File viewer: the conflict notice, load and preview failures and the unavailable state are shared banners; loading, empty and unsupported states are the shared placeholder and empty state; the large-file choice is a card; More views, hex columns, diff layout and the tasks layout, sort and grouping are shared menus; the tasks search and filter are the shared search and filter strip.
- Folder viewer: a page header with the path, counts and Refresh, the views as tabs from 600px and a View menu with More under it, so nothing is cut off on a phone. Its states are shared parts, and a size calculation is a banner with Cancel.
- Explorer, Documentation, Changes and Agents panes: rows, trees, drag and drop and density are unchanged. Their empty, loading and error lines are shared parts at row size, and their colours are the shared tokens. An agent's state is one of the shared status words, with its colour kept.
- Folders column: the delete question, the forge sign-in and the worktree offer use shared buttons and fields; an empty folder says what it is and offers New terminal as a shared button. The name dialog for a new file, a new folder or a rename uses the shared field and buttons.
- Around a terminal: the search bar, the approval strip, the notices for input, paste, drop and the clipboard, and Retry use shared buttons and tokens, in the same place and size. The context menu looks like the shared menu.
- Start chooser, the no-root state and the folder browser: a page with its heading, the two start tiles, and Recent projects as a card whose first row is its search.
- Edit Project Tab, Edit Terminal Tab, Install Terminay MCP, the update notice and the Performance Log are pages of named cards with shared fields, choices, switches and buttons.
- The design system's banner can offer a second action.

## Capabilities

### New Capabilities

### Modified Capabilities
- `design-system`: a banner can offer two ways out.
- `pull-requests-and-issues`: the screens are built from shared parts in cards, and checks use the shared status words.
- `file-viewer`: the viewer's notices, states, menus and task filters are shared parts.
- `file-explorer-and-folder-tabs`: a folder tab has a page header, tabs of views and shared states; the name dialog says when the name is missing.
- `agent-status-and-sidebar`: the Agents pane says a state in the shared status words.
- `project-folders`: the delete question, an empty folder and the worktree offer use shared parts.
- `project-start-chooser`: the chooser is a page with a card of recent projects.
- `terminal-workspace`: the chrome around a terminal and the tab dialogs use shared parts.

## Impact

- `src/forge/*` (not `ForgeSettings`), `src/components/file-viewer/*`, `src/components/folder-viewer/*`, `src/components/sidebar/*`, `src/workspace/FileExplorerTree.tsx`, `src/components/DocumentationTree.tsx`, `src/components/git-panel/*`, `src/components/folders/*`, `src/components/AgentsSidebar.*`, the chrome in `src/components/TerminalPanel.tsx`, `McpApprovalStrip`, `ContextMenu`, `McpInstallModal`, `AppUpdateDialog`, `PerformanceLogWindow`, `src/workspace/ProjectStartChooser.tsx`, `RootFolderBrowser.tsx`, `NoRootFolderState.tsx`, `src/shared/SharedEditTabRouteBody.tsx`, the name dialog in `src/App.tsx`, and their styles; `packages/design-system` (`Banner`, kitchen sink). `src/components/quickPushModal.css` is deleted: nothing used it.
- E2E specs and source-reading tests for these screens drive the new parts by role, name and data attribute.
- `scripts/ui-adherence/counts.json`: native selects fall from 13 to 3, raw colours from 2147 to 1419, window breakpoints from 24 to 21 and raw layers from 91 to 90.
- Visible: a check reads Failed, Working, Done or Stopped, and a summary says "2 working"; State, Group and Account on the pull request list are menus and Reload is under More; an agent reads Needs you, Working, Done or Idle in sentence case; the folder views are tabs and its size calculation is a banner; diff layout, hex columns, task layout and grouping are menus; the tasks search clears with Escape; an empty folder's words sit at the top left with a primary button; the delete question reads "Delete folder" with Delete before Cancel; the terminal search says Previous and Next in words; Save comes before Cancel in the tab dialogs; the shell profile is the shared choice and Track activity is a switch; the start chooser starts at the top left of its pane.
