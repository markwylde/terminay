## ADDED Requirements

### Requirement: Creating a memory never replaces another

Creating a memory SHALL NOT change any file already in the bot's `memories` directory, including the index and a memory still held by an Undo toast. A taken name SHALL be refused with a `conflict` error naming the file, changing nothing. The server's check SHALL be an exclusive create, so a file written after the tab loaded its list is not replaced. A create SHALL accept any text up to 1 MiB. Saving an existing memory SHALL write it in place.

#### Scenario: Title matches an existing memory

- **WHEN** a bot has `deploy-notes.md` and the user creates a new memory titled Deploy notes
- **THEN** the Title field says `deploy-notes.md` already exists and was not changed, focus is in the Title field, the draft keeps its text, and `deploy-notes.md` holds its earlier text

#### Scenario: Another title after a refusal

- **WHEN** the create is refused and the user changes the title to Deploy checklist and creates it again
- **THEN** `deploy-checklist.md` is created and listed, and `deploy-notes.md` is unchanged

#### Scenario: Different title, same file name

- **WHEN** a bot has `deploy-notes.md` and the user creates a memory titled Deploy  Notes!
- **THEN** the create is refused and `deploy-notes.md` is unchanged

#### Scenario: File appears after the list loaded

- **WHEN** the bot's agent writes `deploy-notes.md` after the tab loaded its list, and the user then creates a memory titled Deploy notes
- **THEN** the server refuses the create with a `conflict` error, the Title field says so, and the agent's file is unchanged

#### Scenario: Index exists

- **WHEN** a create names `MEMORY.md` and the index exists
- **THEN** the server refuses it and the index is unchanged

#### Scenario: Text without a final line break

- **WHEN** a user creates a memory whose text does not end with a line break and is larger than 64 KiB
- **THEN** the memory is created with exactly that text

#### Scenario: Saving an existing memory

- **WHEN** a user edits `deploy-notes.md` and saves it
- **THEN** the file holds the edited text

### Requirement: A taken memory name is reported on the Title field

When Create memory finds the new memory's file name taken, the Memories tab SHALL say so on the Title field, naming the file and that it was not changed, move focus to the Title field, and keep the draft's title and text. The message SHALL clear when the title changes.

#### Scenario: Refusal keeps the draft

- **WHEN** a user's create of Deploy notes is refused because `deploy-notes.md` exists
- **THEN** the Title field says `deploy-notes.md` already exists and was not changed, focus is in the Title field, and the title and text are still there

#### Scenario: Editing the title clears the message

- **WHEN** the Title field reports a taken name and the user types another title
- **THEN** the message is gone
