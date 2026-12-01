## Context

ADR 0156 puts shared UI in `packages/design-system` and measures it against the 62 rules. Settings, the bots screens, Home and Automations were rebuilt from it. The screens beside a project's terminals were the rest. `pull-requests-and-issues`, `file-viewer`, `file-explorer-and-folder-tabs`, `project-folders`, `agent-status-and-sidebar`, `project-start-chooser` and `project-sidebar-layout` pin much of their behaviour and some layouts.

## Goals / Non-Goals

**Goals:** the Settings look on these screens where they are pages; shared controls, status words and tokens on the working surfaces; nothing on the bare page; the same behaviour as before.

**Non-Goals:** changing what is stored, when it is saved or how it is validated; the terminal canvas, its size, focus and input; the inside of the code, diff, hex and document editors; drag and drop, selection, keyboard and virtualisation of the trees; Undo and saving as you type (rules 32 and 33); offline and lost-connection behaviour (rules 44 and 57); project and terminal tabs (rule 51).

## Decisions

- **Dense tools stay dense.** The explorer, documentation and changes trees, the Folders column, the agents list, folder lists and galleries, code, diffs and the terminal keep their rows and spacing. Only their chrome changed: headers, toolbars, menus, buttons, empty and error states, status words and colours. Their rows are not put in cards.
- **The tree step stays 12px.** Rule 52 asks for 16px a level. Changing it moves every row of four trees and the specs that measure them, so it is listed and not done.
- **Pages get cards.** Pull Requests and Issues, a pull request, an issue, the start chooser, the tab dialogs, Install Terminay MCP and the Performance Log are named cards of rows, as Settings is.
- **The pull request list keeps its resizable preview.** The spec pins its widths, keyboard steps and stacking, which the shared list-and-detail does not do. The panes hold shared parts.
- **Statuses use the eight words.** A check is Failed, Working, Done or Stopped. An agent is Working, Needs you, Done or Idle; a blocked agent reads "Needs you, blocked", so it still differs from one that waits. Urgency colours are kept: failed and needs-you are red, done is green, working is amber.
- **Git's file-state colours, the dirty-branch orange and the merged purple stay as they are.** Specs pin them, and they are the cue people read the trees by.
- **The context menu keeps its own component,** drawn like the shared menu. It has headings, trailing actions and a host of its own that the shared menu lacks, and ten screens and many specs use it.
- **The delete question keeps its own dialog,** because it asks where the folder's terminals go as well as whether to delete. Its buttons are shared, Delete first and Cancel focused.
- **Forms that make something always answer (rule 34):** the name dialog, the forge sign-in, Review with agent and Start work say what is missing on the field.
- **The Performance Log keeps its dense tables** inside its cards. The shared table takes text only, and the spec reads its rows.
- **Screens inside a project are held dark** with `Dark`, like the workspace around them. The Performance Log follows the system, as its own window.
- **Not done, because they change behaviour:** the lost-connection strip (rule 57), Escape clearing a terminal search before closing it (rule 49), Undo in place of asking (rule 32), and the folder browser's tiles staying pressable while busy (rule 34).

## Risks / Trade-offs

- Tests that read status text, class names or native selects changed with the wording and markup. They now use roles, names and data attributes.
- Icon-only Reload and Stop buttons remain in the sidebar pane headers and the Git tab pane headers. Tests and the pane layout pin them; rule 35 wants words.
- The Agents pane keeps a 12px edge, the sidebar's own, where the rules ask for 16px.
- The update notice, the degraded-terminal banner, the forge sign-in, a failed agent and the changes read error were converted from the code; no test reaches them for a screenshot.

## Approval button labels

The approval buttons read "Allow one time" and "Allow this session" (sentence case, rule 46). The main specs that quote the labels (`mcp-permissions`, `agent-chat`, `pixel-pet`, `automations`) are reworded in place, since only the capitalisation changes.
