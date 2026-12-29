## ADDED Requirements

### Requirement: Ambiguous dependencies block bundle export

If an item dependency matches multiple items of the same kind on the source,
using names trimmed and compared without case, export SHALL refuse the entire
selection before the Desktop save dialog. It SHALL show the referring item's
name and the duplicate dependency's kind and name.

#### Scenario: Two macros share a referenced name

- **WHEN** the user exports an automation that runs one of two source macros named "Build"
- **THEN** export shows which automation references the duplicate macro name "Build" and opens no save dialog

#### Scenario: Two custom shell profiles match a referenced name

- **WHEN** the selection contains an independent item and an automation that uses custom shell profile "Fish", and the source also has a custom profile named " fish "
- **THEN** export shows which automation references the duplicate shell profile name "Fish" and writes nothing from the selection

#### Scenario: Other source items share names

- **WHEN** the user exports an automation that references the only macro named "Build", and the source also has custom shell profile "Build" and two macros named "Test"
- **THEN** the bundle contains the automation and macro "Build"
