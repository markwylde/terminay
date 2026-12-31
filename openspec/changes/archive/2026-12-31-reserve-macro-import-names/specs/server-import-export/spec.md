## MODIFIED Requirements

### Requirement: Clash choices by kind

Macros, workflow templates, custom shell profiles, and automations SHALL offer
**Replace**, **Keep both**, and **Skip**. **Keep both** SHALL add the source as
`<name> (n)` using the first free suffix from 2. A name is taken within its
kind and target if it exists, is a planned addition (including dependencies),
or was used by an earlier copy in the apply. Settings categories SHALL offer
**Replace** and **Skip**. **Replace** SHALL copy every category field from the
source.

#### Scenario: Keep both

- **WHEN** the user chooses **Keep both** for "Count" on a target that already has "Count"
- **THEN** applying adds the source copy on the target as "Count (2)" and leaves the existing one unchanged

#### Scenario: Keep both with a selected addition

- **WHEN** the target holds "Build", the user chooses **Keep both** for "Build", and the same plan adds the selected macro "Build (2)"
- **THEN** applying preserves the original "Build", adds the selected macro as "Build (2)", and adds the extra copy of "Build" as "Build (3)"

#### Scenario: Keep both with a dependency addition

- **WHEN** the target holds "Build", the user chooses **Keep both** for "Build", and the same plan adds "Build (2)" as an automation dependency
- **THEN** applying adds the dependency as "Build (2)" and binds the automation to it, while the extra copy of "Build" is added as "Build (3)"

#### Scenario: Settings category clash

- **WHEN** the Theme category differs on a target
- **THEN** review offers Replace and Skip only, and after Replace the Theme cell shows **same**
