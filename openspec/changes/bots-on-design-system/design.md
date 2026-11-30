## Context

ADR 0156 puts shared UI in `packages/design-system` and measures it against the 62 rules. Settings was rebuilt from it in `settings-on-design-system` and `settings-categories-on-design-system`. The bots screens are the largest part of the workspace still drawn by hand. Many open changes pin their behaviour and some of their layouts.

## Goals / Non-Goals

**Goals:** the Settings look on every bots screen, shared controls and status words, nothing on the bare page, the same behaviour as before.

**Non-Goals:** changing what is stored, when it is saved, or how it is validated; Undo, saving as you type and drafts (rules 32 to 34); offline and lost-connection behaviour (rules 44 and 57); the inside of the conversation (transcript, thread panel, composer text area, desktop and shell streams, pane resizing); a light theme for the workspace.

## Decisions

- **The bot tab is a shared page with the entity header.** It is composed from `Page`, `EntityHeader`, `Tabs`, `PageHeader` and `PlaceRows` rather than `EntityPage`, because Chat is a view with no place of its own. The Chat and Configure switch, the agent line and the narrow header's one menu are specified, so they stay; the switch is two pressed buttons, and the menu marks the current view.
- **Under 600px Configure opens on Profile, and its places are rows behind the back link.** Opening on Profile is specified. Tabs that scroll are not allowed, so the back link leads to the list of places.
- **Environment's Files, Shell, Desktop and Containers are opened from rows,** and the tabs' row shows a back link while one is open. This removes the tabs inside a tab. Which view is open is the same state as before.
- **The bots screens are held dark.** The workspace has no light theme, and a light page between a dark tab strip and a dark sidebar would look broken. `Dark` pins the dark tokens for a surface and for the menus, sheets and confirmations opened from it. The bots palette variables now read those tokens, so parts that are not rebuilt yet match. No security or protocol boundary is crossed: this is renderer styling only.
- **Statuses use the eight words.** Session and machine states map to them in one place, with the finer state as detail where the word alone would lose it. A bot that is turned off is Stopped with the detail "turned off", since rule 39 allows only the eight words; the open `compact-bot-tab-header` change is reworded to match. A trigger's states follow the same rule: "Stopped, turned off", "Idle, waiting", "Working, retrying", "Queued, 2 missed"; the `bot-triggers` delta rewords the two requirements that named Disabled and Waiting.
- **Specified layouts are kept and restyled:** the triggers table and its phone cards, the trigger editor sheet, the compact Bots page on a phone, the resizable rail and side panes, and the composer.
- **Explicit Save stays** on the profile, trigger editor, memory editor and environment settings. Saving on change is a behaviour change left for a later change.

- **Left as they are:** the Files table with its context menu and inline delete, the trigger row's in-place delete, the chat's Clear chat dialog, message actions and attachment buttons. Open specs and tests pin their focus and layout.
- **The dashboard keeps one card a bot.** A list of rows under column heads was tried and read as worse than the tiles, so the grid stays, drawn with the shared tokens, status and buttons. Its filter is the shared search as the first row above the cards, not a box in the header, because rule 36 puts search at the top of what it searches.
- **A form's button always answers (rule 34).** Create bot, Create memory, Save limits, a token's Save and a trigger's Save are never disabled; pressing one shows each wrong field's error and focuses the first. Saving an existing memory with nothing changed stays off, because there is nothing to make.
- **Shell and Desktop stay openable while the machine is stopped,** because the open view is where the machine is created or started, as specified. Their rows say so instead of being turned off.
- **Not done, because they change behaviour:** Undo and drafts (rules 32 and 33), and the offline and lost-connection rules (44 and 57).

## Risks / Trade-offs

- Tests that read status text or class names changed with the wording and markup. They now use roles, names and data attributes.
- At exactly 600px the header follows the page's breakpoint, which treats 600px as wide; the open header change words it as "600px or narrower".
- A confirmation opened from a bots screen is dark while one opened from the rest of the workspace follows the system.
