## ADDED Requirements

### Requirement: Pull request and issue screens are built from shared parts in cards
The Pull Requests and Issues sections, a pull request and an issue SHALL be built from the shared parts. The section's header SHALL carry its count and Refresh. The filters SHALL be one card, and each repository SHALL have its name above a card holding one row for each item, with the item's state mark, labels, checks and worktree. A pull request or an issue SHALL show its facts, its checks, its actions, its description and its recent comments as named cards.

#### Scenario: A repository with two pull requests
- **WHEN** a user opens Pull Requests with two open pull requests in one repository
- **THEN** a card named after the repository holds two rows, each with its state mark, number, author and labels

#### Scenario: A disabled action
- **WHEN** a pull request cannot be checked out
- **THEN** the action is dimmed and its reason is said under it

### Requirement: Checks use the shared status words
A check SHALL read Failed, Working, Done or Stopped, with its mark in the matching colour, and failed checks SHALL stay red. A summary of checks SHALL count them in the same words.

#### Scenario: Two failed checks
- **WHEN** a pull request has two failed checks and one passed
- **THEN** its row says 2 failed in red, and its Checks card lists the two as Failed before the one that is Done

### Requirement: The forms always answer
Review with agent and Start work SHALL be cards of shared fields. Their button SHALL always be pressable, and pressing it with something missing SHALL say what on its field.

#### Scenario: Starting work without a branch name
- **WHEN** a user presses the button with the branch name empty
- **THEN** the field says what is missing and takes focus, and nothing starts
