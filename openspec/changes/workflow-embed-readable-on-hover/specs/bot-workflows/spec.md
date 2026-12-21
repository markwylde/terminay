## ADDED Requirements

### Requirement: Pointing at a shown workflow keeps it readable

While the pointer is on a shown workflow, in a message or on a bot's Workflows page, everything it shows SHALL stay drawn and in the same place, in both the dark and the light appearance. The workflow SHALL answer the pointer with a tint behind its content that holds while the pointer is on its face and off its pull request and other controls and, in a message, differs from the message's own. Pressing anywhere else on its face SHALL open or close its steps. Its pull request and other controls SHALL keep their own press, and the checks SHALL give every count when pointed at.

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
