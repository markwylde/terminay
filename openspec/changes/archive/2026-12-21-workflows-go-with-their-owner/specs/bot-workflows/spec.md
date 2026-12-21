## MODIFIED Requirements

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
