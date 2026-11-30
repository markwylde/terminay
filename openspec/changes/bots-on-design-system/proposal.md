## Why

Settings is built from the design system and looks like one product. The bots screens were not: the bot tab, its Profile, Environment, Memories, Triggers and Sessions, the Bots dashboard and the New bot dialog each drew their own headers, tabs, selects, buttons, switches, status chips and cards. Labels and help sat on the bare page, groups ran into each other, and the same status had a different word and colour on each screen.

## What Changes

- A bot's tab is the shared entity page: its header keeps the avatar, name and status on screen, Configure's places are the shared tabs with their counts from 600px, and rows behind a back link under it. Under 600px the header's actions are one More menu.
- Every group of settings and facts has its name above one card: a line between rows, the control at the end of the row from 600px, a band to both edges on a phone. No label, help or empty message sits on the bare page.
- Selects and pairs of option buttons are the shared choice, on/off settings are switch rows, text is the shared field, and buttons, menus, empty states, banners and tables are the shared ones.
- A bot's machine and its sessions use the eight shared status words. A finished session says Done, a running one Working.
- Environment has no tabs inside a tab: Files, Shell, Desktop and Containers open from rows on it, with a back link in the tabs' row.
- Destructive actions that cannot be undone ask through the shared confirmation, naming the thing and what is lost.
- The Bots section keeps a card for each bot in a grid that fills the pane, with the bot's status as the shared status and its actions as shared buttons. The filter is the first row above the cards (rule 36). The engine summary and Needs you are cards in the rail.
- Create bot, Create memory, Save limits, a token's Save and a trigger's Save are never disabled: pressing one says what is missing on its field and goes there (rule 34).
- The image build page, the New bot dialog, the triggers list and its editor, Sessions, Memories and the chat rail are built from the same cards and rows. The triggers table above 520px, its cards at 520px and under, and the editor sheet keep their layout.
- The bots screens stay dark, like the workspace around them, whatever the system's colour setting.
- The design system gains a surface held dark, a count on a tab, a pressed button for a view switch, and a chosen item in a menu. A long text area in a card sits under its label whether or not it has help.

## Capabilities

### New Capabilities

### Modified Capabilities
- `design-system`: a surface can be held dark with its overlays; tabs show counts; a button and a menu item can say which view is chosen.
- `bot-triggers`: a trigger's status is one of the shared status words with its state as detail.
- `terminay-bots`: the bots screens are built from shared parts in cards, use the shared status words, and ask before destructive actions.

## Impact

- `src/workspace/bots/*` (the bot tab, panels, dashboard, dialogs and their styles); `packages/design-system` (`Dark`, `Tabs`, `Button`, `MenuButton`, styles, kitchen sink).
- `scripts/bots-ui.test.mjs`, `scripts/bots-ui-harness.tsx`, `e2e/bots.spec.ts` and `e2e/design-system.spec.ts` drive the new parts by role, name and data attribute.
- `scripts/ui-adherence/counts.json`: native selects, raw colours, window breakpoints and raw layers fall.
- Visible: status words change (Completed is Done, Running is Working), labels are sentence case, the narrow header's gear is a More button, Environment's sub-tabs are rows and its details are always shown, a bot that is turned off or a trigger that is turned off reads "Stopped, turned off" instead of "Disabled", a waiting trigger reads "Idle, waiting", times read "Today 22:00", and deleting a bot, deleting a token, removing a container, recreating a container, switching engine and resetting a trigger's memory ask through the shared confirmation.
