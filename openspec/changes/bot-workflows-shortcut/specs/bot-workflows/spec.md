## MODIFIED Requirements

### Requirement: A bot's Workflows page

Bot settings SHALL have a Workflows page listing the workflows that bot owns, unfinished first and then finished, newest first in each. Each SHALL show its title or name, its state in words, its progress, its pull request if it has one, and open to its steps. The user SHALL be able to delete one after confirming, which SHALL be the page's only change to a workflow. The page's entry SHALL show how many are unfinished, the bot's context rail SHALL list its unfinished ones, the rail's Shortcuts SHALL offer the page as Workflows, last, after Triggers, whether or not the bot has any, with how many are unfinished when there are some, and all of it SHALL follow changes live. For a bot whose server does not offer `workflows.v1`, neither the page nor the shortcut SHALL be offered. A bot with none SHALL show an empty state.

#### Scenario: Unfinished first
- **WHEN** a bot has one finished and two unfinished workflows
- **THEN** the page lists the two unfinished ones first, and its entry shows 2

#### Scenario: Deleting
- **WHEN** the user deletes a workflow and confirms
- **THEN** it leaves the page and Home, and the bot's next read of it is refused as not found

#### Scenario: From the context rail's Shortcuts
- **WHEN** a bot has two unfinished workflows and one finished, and the user presses Workflows, which shows 2, in the Shortcuts of its context rail
- **THEN** the bot's settings tab comes forward on its Workflows page, listing all three and no other owner's

#### Scenario: Shortcut with nothing unfinished
- **WHEN** every workflow of a bot is finished, and the user presses Workflows in Shortcuts, which shows no count
- **THEN** the Workflows page lists the finished ones

#### Scenario: Shortcut for a bot with no workflows
- **WHEN** a bot has no workflows, and the user presses Workflows in Shortcuts, which shows no count
- **THEN** the Workflows page shows its empty state

#### Scenario: Shortcut count follows changes
- **WHEN** one of a bot's two unfinished workflows finishes while its context rail is shown
- **THEN** Workflows in Shortcuts changes from 2 to 1

#### Scenario: A server without workflows
- **WHEN** a bot's server does not offer `workflows.v1`
- **THEN** its Shortcuts and its settings offer no Workflows
