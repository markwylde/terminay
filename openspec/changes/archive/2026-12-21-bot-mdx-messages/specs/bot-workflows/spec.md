## MODIFIED Requirements

### Requirement: Briefings ask for a workflow

Every briefing SHALL tell the bot to use a workflow for work with several steps or dependencies between them, to report each step as it happens, and to show the workflow in the message about that work instead of writing its progress as text. It SHALL give the form of the tag, say that the tag goes in a message's text, and keep a message's MDX for what is not a set of steps.

#### Scenario: A scheduled run
- **WHEN** a scheduled execution is briefed
- **THEN** its briefing names `workflows_create`, `workflows_step` and the `<workflow id="…">` tag

#### Scenario: Steps are not drawn by hand
- **WHEN** any execution is briefed
- **THEN** its briefing says to show steps with the tag in the text, and to use `mdx` for other content
