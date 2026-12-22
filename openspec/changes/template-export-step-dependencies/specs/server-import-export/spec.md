## ADDED Requirements

### Requirement: Workflow templates keep their step dependencies

A workflow template's portable content SHALL carry, on each step whose
dependencies differ from the default, `after`: the positions, counted from zero
and ascending, of the earlier steps it waits on. The default is nothing for the
first step and the step directly above for any other, and a step with the default
SHALL carry no `after`. A written template's steps SHALL wait on the target's own
steps at those positions, and comparison SHALL include the dependencies.

#### Scenario: Steps that start together

- **WHEN** a template whose first two steps wait on nothing and whose third waits on both is copied to another server, or exported, imported and copied
- **THEN** the written template has the same dependencies

#### Scenario: Flattened copy

- **WHEN** a target holds a template of the same name and steps in which each step waits on the one above, and the source's steps do not
- **THEN** the target's cell shows **differs**

#### Scenario: Linear template

- **WHEN** every step of a template waits on the step above it
- **THEN** its portable steps carry no `after`

### Requirement: Imported step dependencies are checked

A bundle SHALL be refused when a step's `after` is not a list of distinct
positions of earlier steps, or when a template has more than 200 dependencies,
counting default ones. A list that is out of order, or that states the default,
SHALL be accepted and read as the same template.

#### Scenario: A dependency on a later step

- **WHEN** the user imports a file in which a step's `after` names its own position or a later one
- **THEN** the import is refused with that reason

#### Scenario: A hand-written list

- **WHEN** an imported step names its dependencies out of order, or names only the step above it
- **THEN** the template compares the **same** as a server's copy of it

## RENAMED Requirements

- FROM: `### Requirement: Bundles with built-in shell profile references are version 2`
- TO: `### Requirement: A bundle records the version its content needs`

## MODIFIED Requirements

### Requirement: A bundle records the version its content needs

A bundle that holds a workflow template step carrying `after` SHALL record format
version 3. Otherwise, a bundle that carries a built-in shell profile reference
SHALL record format version 2, and any other bundle SHALL record format version
1. A client that cannot keep what a version adds therefore refuses the file
instead of copying an automation without its shell, or a template without its
dependencies. Import SHALL accept versions 1, 2 and 3.

#### Scenario: Exporting an automation in a discovered shell

- **WHEN** the user exports an automation that runs in the discovered profile "Zsh"
- **THEN** the bundle records format version 2

#### Scenario: Exporting macros only

- **WHEN** the user exports three macros
- **THEN** the bundle records format version 1

#### Scenario: Exporting a template with step dependencies

- **WHEN** the user exports a template whose third step waits on its first two, with an automation in a discovered shell
- **THEN** the bundle records format version 3
