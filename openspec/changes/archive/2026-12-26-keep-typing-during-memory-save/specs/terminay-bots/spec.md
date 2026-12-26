## ADDED Requirements

### Requirement: Saving a memory keeps later typing

Saving an existing memory or the memory index SHALL NOT discard text typed while the save is in progress. When the save answers, the editor SHALL keep that text as unsaved, with Save available to write it.

#### Scenario: Typing while a memory saves

- **WHEN** a user saves a memory and types more before the save answers
- **THEN** the editor keeps everything typed after the save answers, and Save is available

#### Scenario: Saving the later typing

- **WHEN** the user then saves again and that save answers
- **THEN** the whole text is written and nothing is left unsaved
