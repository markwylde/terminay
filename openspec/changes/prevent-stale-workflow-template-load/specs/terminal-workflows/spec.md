## MODIFIED Requirements

### Requirement: Server-owned revisioned template state

Workflow templates and their categories SHALL be server-owned, revisioned state of each Terminay Server, loaded, normalised, saved, and published through the application protocol as macros are. Categories SHALL be an ordered list of unique, non-empty names, and a category SHALL persist while it holds no template. Template order SHALL be saved. A template whose stored category is not in the category list SHALL be treated as having no category. A command that carries no category list SHALL leave the stored list unchanged.

#### Scenario: A second client sees a saved template

- **WHEN** a user saves a template on one client while another client of the same server has Settings open
- **THEN** the other client lists the saved template without reopening Settings

#### Scenario: Templates survive a restart

- **WHEN** the server restarts
- **THEN** every saved template, its order, and the category order are unchanged

#### Scenario: An initial read completes after a save

- **WHEN** an initial read finishes after a save commits a newer revision, and another save supplies the expected revision from before that commit
- **THEN** the late read and subsequent reads return the committed templates and revision, the stale save conflicts with that revision, and the stored state is preserved

#### Scenario: A save without an expected revision follows a late initial read

- **WHEN** an initial read completes after a save to a nonempty store, and a second save adds a template without specifying an expected revision
- **THEN** the second save advances the committed revision and preserves the existing templates
