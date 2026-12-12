## ADDED Requirements

### Requirement: Built-in shell profile references bind by name on the target

An automation's reference to a system or discovered shell profile SHALL be
carried as a built-in shell profile reference: a named reference to a profile
the target supplies itself, never to an item that is copied or exported. An
automation SHALL NOT carry both a shell profile and a built-in shell profile
reference. Review SHALL bind it to the target's one system or discovered
profile whose name matches, ignoring case and surrounding space, and SHALL
never add a dependency for it.

#### Scenario: Automation in a discovered shell

- **WHEN** an automation runs in the discovered profile "Zsh" and the user copies it to a target that has its own discovered "Zsh"
- **THEN** no shell profile is added as a dependency, and the copy is written pointing at the target's own "Zsh"

#### Scenario: Automation in the System default

- **WHEN** an automation runs in "System default" and the user copies it to another server
- **THEN** the copy is written pointing at that server's own "System default"

#### Scenario: Automation in a discovered shell round trip

- **WHEN** the user exports an automation that runs in the discovered profile "Zsh" and imports the file
- **THEN** the import is accepted, with no shell profile item in the file, and the column shows the automation

### Requirement: An unresolvable built-in shell profile blocks review

Review SHALL block an automation, with a reason naming the profile, when its
built-in shell profile reference matches no system or discovered profile on the
target, matches more than one, or the target's shell profiles cannot be read. A
custom profile of the same name SHALL NOT satisfy it.

#### Scenario: Target lacks the built-in shell

- **WHEN** the user copies an automation that runs in the discovered profile "Zsh" to a target whose only "Zsh" profile is a custom one
- **THEN** review blocks the automation with a reason naming "Zsh" and nothing is written for it

#### Scenario: Two built-in shells share the name

- **WHEN** the target has two discovered profiles named "Zsh"
- **THEN** review blocks the automation saying more than one shell profile has that name

### Requirement: Review warns about an unavailable built-in shell

When a built-in shell profile reference binds to a target profile that reports
itself unavailable, review SHALL warn with the target's reason. Built-in
profiles SHALL be read from the target's catalogue alone, so a custom profile
that cannot be read does not hide them.

#### Scenario: System default has no usable shell

- **WHEN** the user copies an automation that runs in "System default" to a target whose System default reports no usable system shell
- **THEN** review warns that "System default" is unavailable there, with that reason

#### Scenario: A custom profile cannot be read

- **WHEN** the target's catalogue loads but one custom profile's detail cannot be read
- **THEN** an automation that runs in "System default" still binds to the target's System default

### Requirement: Bundles with built-in shell profile references are version 2

A bundle that carries a built-in shell profile reference SHALL record format
version 2, and any other bundle SHALL record format version 1, so that a client
that cannot bind built-in references refuses the file instead of copying the
automation without its shell. Import SHALL accept versions 1 and 2.

#### Scenario: Exporting an automation in a discovered shell

- **WHEN** the user exports an automation that runs in the discovered profile "Zsh"
- **THEN** the bundle records format version 2

#### Scenario: Exporting macros only

- **WHEN** the user exports three macros
- **THEN** the bundle records format version 1

### Requirement: Forbidden fields are structural

A forbidden field SHALL be a key named `id`, `macroId`, `shellProfileId`,
`revision`, `cursor`, `evaluatedThrough`, or `schemaVersion` in a structural
position of an item: its content, a macro field or step, a workflow step, a
shell profile's target, or an automation's trigger, action, or settings. Keys
inside a shell profile's environment, an automation's macro field values, or a
settings category's values SHALL NOT be forbidden fields.

#### Scenario: User-named keys that look like ids

- **WHEN** the user exports a shell profile with an environment variable named `id` and an automation whose macro field value is keyed `revision`, and imports the file
- **THEN** the import is accepted and both items are shown

#### Scenario: A structural id

- **WHEN** the user imports a file in which a macro field carries an `id`, or an automation's action carries a `shellProfileId`
- **THEN** the import is refused naming the forbidden field

## MODIFIED Requirements

### Requirement: Dependencies are resolved to reviewed items

When the target lacks the item an automation's macro or custom shell profile
reference names, review SHALL add that item to the copy as a dependency and
SHALL show it. When the target has the item, the reference SHALL bind to the
item that the dependency's own decision produces: Replace binds to the replaced
item, Keep both to the new copy, and Skip or up to date to the target's existing
item. A dependency that fails, is blocked, or changed since review SHALL block
the automation, which SHALL then be reported as blocked by dependency and not
written. A reference that resolves to no item SHALL block the automation in
review.

#### Scenario: Automation with a macro the target lacks

- **WHEN** the user copies an automation that runs macro "Clean worktrees" to a target without that macro
- **THEN** review adds "Clean worktrees" as a dependency, and applying writes the macro and then the disabled automation pointing at the new macro

#### Scenario: Keep both on a dependency

- **WHEN** the referenced macro differs on the target and the user chooses Keep both for it
- **THEN** the copied automation points at the new "Clean worktrees (2)", not the existing macro

#### Scenario: Dependency fails

- **WHEN** the dependency macro's write fails
- **THEN** the automation is not written and is reported as blocked by dependency

### Requirement: Bundle file import

**Import file…** SHALL read a bundle that the user chooses and validate all of
it before showing anything. A valid bundle SHALL become a read-only column
named after the file. That column SHALL be usable as a source and never as a
target. A bundle SHALL be refused with a reason, and nothing from it shown or
written, when any of these hold:
- it is malformed;
- it has an unknown format or version;
- it is over size;
- it holds an unknown kind or a forbidden field;
- it holds two items with the same key;
- an item breaks its kind's bounds;
- a macro or custom shell profile reference names no item in the bundle.

#### Scenario: Round trip

- **WHEN** the user exports three macros from Local and imports the file
- **THEN** a read-only column named after the file shows those three items as **same** as Local

#### Scenario: Invalid bundle

- **WHEN** the user imports a file that holds an item id
- **THEN** the import is refused with that reason and no column is added

#### Scenario: Missing custom shell profile

- **WHEN** the user imports a file whose automation names custom shell profile "Fish" and the file holds no "Fish" item
- **THEN** the import is refused naming "Fish"
