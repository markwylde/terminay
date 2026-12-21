## Context

`BotContextRail` draws the Shortcuts as design-system `Row`s that call `onConfigure(place)`, which opens the bot settings tab on that place. `BotWorkflowsPanel` is already the `workflows` place: it reads `client.ownedByBot(bot.id)`, so it is scoped to the bot. `BotTab` offers that place only when `WorkflowsContext` has the bot's server. The rail already reads `useBotUnfinishedWorkflows` for its Workflows section.

## Goals / Non-Goals

**Goals:**
- One press from a bot's chat to all of that bot's workflows.
- The same look and behaviour as the other shortcuts.

**Non-Goals:**
- A new workflows view, or a bot filter on Home's Workflows page.
- Showing the context rail on a narrow tab.
- Changing the rail's Workflows section, which stays a live list of unfinished work.

## Decisions

- **Open the bot's existing Workflows page.** `onConfigure('workflows')`, as the rail's Workflows section does. Alternative rejected: opening Home's Workflows page filtered to the bot, which would need a new filter and would leave the bot's own tabs.
- **Last, after Triggers.** The rows after the environment views follow the order of Bot settings' places: Memories, Bookmarks, Triggers, Workflows.
- **The `ListChecks` icon,** the one Bot settings gives the same place.
- **The count is of unfinished workflows,** the number Bot settings shows beside the place, and is left out at zero, as Bookmarks leaves its own out.
- **Offered only when `WorkflowsContext` has the bot's server,** the test `BotTab` uses for the place, so the shortcut never opens a page that is not there. The entry appears once the server's first read lands and leaves while a connection is replaced, so the row can arrive just after the rail does; it comes and goes with the page it opens. Publishing an entry before its first read would change every reader of that context and is left out.
- **Its hook is `data-terminay-bot-rail-shortcut="workflows"`.** `data-terminay-bot-rail-workflows` is already the rail section's list.

No security or process boundary is crossed: the renderer uses a read it already has, for the bot whose tab is open.

## Risks / Trade-offs

- [Two rows named Workflows while work is unfinished: the section and the shortcut] → They differ in job: the section is live progress, and the shortcut is always in the same place and leads to finished work too. Desktop likewise has both a section and a shortcut.
- [Past five unfinished, the section's All workflows row opens the same page] → It stays: it says the section's list is cut short, which a row further down cannot.
