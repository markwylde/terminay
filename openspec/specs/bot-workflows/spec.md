# bot-workflows Specification

## Purpose

A bot keeps workflows for its own work without opening a terminal, and can show any workflow live inside a message.

## Requirements

### Requirement: A bot manages its own workflows

The runtime tools SHALL let an execution list, read, create, change and delete workflows owned by its bot, report their steps, and list the server's workflow templates, whether or not the bot has Terminay control. They SHALL reach no workflow with another owner. A workflow SHALL outlive the execution that created it, and any later execution of the bot SHALL be able to continue it. The rules for steps, dependencies, sizes and titles SHALL be those of every workflow. An execution that is revoked SHALL be refused. Text SHALL be redacted as a post is.

#### Scenario: A later run continues
- **WHEN** one execution creates a workflow, and a later execution of the same bot sets a step to done by the step's id
- **THEN** the workflow shows that step done

#### Scenario: No Terminay control
- **WHEN** a bot without Terminay control creates a workflow
- **THEN** it is created, and no terminal is opened

#### Scenario: Another owner's workflow
- **WHEN** an execution reads, changes or deletes a workflow of a terminal or of another bot through these tools
- **THEN** it is refused as not found and nothing changes

#### Scenario: From a template
- **WHEN** an execution creates a workflow with a template's id
- **THEN** the bot's workflow has a copy of that template's steps, none started

### Requirement: Changing a workflow's steps keeps what is known

Changing the steps of a workflow SHALL replace its list of steps with the one given. A step given with the id of a step the workflow has SHALL keep that step's id, status, note and times; any other SHALL be new and not started. The workflow SHALL keep its own id, so everything that shows it follows the change.

#### Scenario: A step is added half way
- **WHEN** a workflow has "Reproduce" done and "Fix" running, and its steps are changed to those two, by id, with "Docs" after them
- **THEN** "Reproduce" is still done, "Fix" is still running, and "Docs" is not started

### Requirement: Runtime workflow answers fit their bound

Every answer of the runtime workflow tools SHALL fit the runtime's response bound. Lists SHALL be paged, and a workflow whose steps do not fit one answer SHALL be read in parts by a cursor, so that every step can be read.

#### Scenario: The largest workflow
- **WHEN** a bot has a workflow of 50 steps with the longest titles and notes, and reads it following the cursor
- **THEN** it receives all 50 steps once each, and no answer is refused for its size

### Requirement: Briefings ask for a workflow

Every briefing SHALL tell the bot to use a workflow for work with several steps or dependencies between them, to report each step as it happens, and to show the workflow in the message about that work instead of writing its progress as text. It SHALL give the form of the tag, say that the tag goes in a message's text, and keep a message's MDX for what is not a set of steps.

#### Scenario: A scheduled run
- **WHEN** a scheduled execution is briefed
- **THEN** its briefing names `workflows_create`, `workflows_step` and the `<workflow id="…">` tag

#### Scenario: Steps are not drawn by hand
- **WHEN** any execution is briefed
- **THEN** its briefing says to show steps with the tag in the text, and to use `mdx` for other content

### Requirement: A message shows a workflow

In a bot's message, `<workflow id="…">`, with or without a closing tag or slash, SHALL be drawn as that workflow's progress in place of the tag, wherever in the text it is, and any number up to 20 in one message. It SHALL show the workflow's title or name, its pull request if it has one, its steps done out of the total, its steps as connected dots, and its current step in words. It SHALL follow the workflow as it changes, without the message being edited. It MAY name a workflow of any owner. A tag inside a code span or code block SHALL be left as text, and no other HTML in a message's text SHALL be drawn.

#### Scenario: Two workflows in one message
- **WHEN** a bot posts a message with "Issue 1:", a tag, "Issue 2:" and another tag
- **THEN** each workflow's progress is drawn under its own line, with the text before, between and after them

#### Scenario: Progress moves
- **WHEN** an agent sets a step of a shown workflow to done
- **THEN** the message shows one more step done, and is not marked as edited or unread

#### Scenario: A terminal's workflow
- **WHEN** a bot's message names a workflow owned by a terminal, and that terminal is then closed
- **THEN** the message says the workflow is not available

#### Scenario: A terminal's workflow that has ended
- **WHEN** a bot's message names a workflow of a terminal whose shell has exited and whose tab is still open
- **THEN** the message shows the workflow as it was, and says it has ended

#### Scenario: In code
- **WHEN** a message shows the tag inside a code block
- **THEN** it is shown as written

### Requirement: A shown workflow opens to its steps

Pressing a workflow in a message, by pointer or keyboard, SHALL show its steps with their state and notes under it, and pressing again SHALL hide them. It SHALL change nothing in the workflow.

#### Scenario: Opening the steps
- **WHEN** the user presses a workflow in a message
- **THEN** its steps are listed under it, and the control says it is expanded

### Requirement: Pointing at a shown workflow keeps it readable

While the pointer is on a shown workflow, in a message or on a bot's Workflows page, everything it shows SHALL stay drawn and in place, in both appearances. Its face SHALL take a steady tint behind its content, except over its pull request and other controls, and in a message the tint SHALL differ from the message's own. Pressing the tinted face SHALL open or close its steps; its pull request and other controls SHALL keep their own press, and the checks SHALL give every count when pointed at.

#### Scenario: Pointing at the title
- **WHEN** the user points at a workflow's title in a bot's message
- **THEN** its title, pull request, dots and current step are all still drawn, and the workflow has not moved

#### Scenario: Moving across the workflow
- **WHEN** the user moves the pointer across a workflow's dots
- **THEN** the tint stays on without flickering, and is not the message's own tint

#### Scenario: Pressing away from the title
- **WHEN** the user presses beside a workflow's dots
- **THEN** its steps are listed under it, and pressing there again hides them

#### Scenario: Another control on the workflow
- **WHEN** the user presses a shown workflow's pull request link
- **THEN** the pull request opens, and the steps stay closed

#### Scenario: Pointing at the checks
- **WHEN** the user points at the checks of a pull request with 2 failed and 1 passed
- **THEN** both counts are given

#### Scenario: On the Workflows page
- **WHEN** the user points at a workflow on a bot's Workflows page
- **THEN** its title, state, dots and current step are all still drawn, and its More button still opens its menu

### Requirement: A workflow that cannot be shown says so

A tag whose workflow was deleted, never existed, or is not visible to the reader SHALL be drawn as one quiet line saying the workflow is not available, and SHALL NOT show the tag. While it is being read it SHALL hold its place without an error.

#### Scenario: Deleted workflow
- **WHEN** a shown workflow is deleted
- **THEN** the message says the workflow is not available, and the rest of the message is unchanged

### Requirement: The tag is never read out as text

A notification, excerpt or thread summary made from a message SHALL leave the tag out or name the workflow in words, and SHALL NOT contain the tag's markup.

#### Scenario: Notification
- **WHEN** a bot posts "Working on it" with a tag on the next line
- **THEN** the notification says "Working on it" and holds no `<workflow`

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

### Requirement: Deleting a bot deletes its workflows

Deleting a bot SHALL delete every workflow it owns.

#### Scenario: Bot deleted
- **WHEN** a bot with two workflows is deleted
- **THEN** neither can be read or is listed anywhere
