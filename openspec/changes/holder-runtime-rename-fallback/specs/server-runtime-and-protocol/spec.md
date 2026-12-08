## ADDED Requirements

### Requirement: A damaged holder runtime in use does not stop terminals starting

On Windows, when the copied holder runtime fails its check before a session holder starts but cannot be moved aside because a holder still runs from it, the runtime SHALL be copied again under a name of its own beside it, and the new holder SHALL start from that copy. A copy SHALL be left untouched while anything runs from it. While it stays in use, later holders SHALL reuse a verified copy beside it. Once it is free, it SHALL be moved aside and replaced under its usual name.

#### Scenario: Damaged copy still in use

- **WHEN** a session holder is about to start, the copied runtime fails its check, and a holder is still running from it
- **THEN** preparing the runtime does not fail, the runtime is copied again under another name, the new holder starts from that copy, and the running holder keeps its terminals

#### Scenario: Next holder while the damaged copy is still in use

- **WHEN** another session holder is about to start while the damaged copy is still in use and a verified copy beside it exists
- **THEN** that copy is reused and nothing is copied again

#### Scenario: A damaged copy beside it is not reused

- **WHEN** the only copy beside the damaged one is incomplete or fails its check
- **THEN** it is not used, a new verified copy is made, and the damaged one is removed once nothing runs from it

#### Scenario: The old holder has gone

- **WHEN** a session holder is about to start after every holder running from the damaged copy has exited
- **THEN** the damaged copy is moved aside and the runtime is copied again under its usual name, a copy beside it that a holder still runs from is kept, and copies nothing runs from are removed

### Requirement: Pruning holder runtime copies keeps the copies in use

On Windows, pruning the copied holder runtimes SHALL keep the copy the current preparation chose, every copy something still runs from, and any copy of the build being made or made beside the usual one in the last ten minutes, and SHALL remove the others. A copy that cannot be removed SHALL be kept, and SHALL NOT fail the start of a session holder.

#### Scenario: Pruning right after the fallback

- **WHEN** pruning runs after the runtime was copied beside a damaged copy in use, before any holder has started from the new copy
- **THEN** both the new copy and the damaged copy in use are kept

#### Scenario: A copy pruning cannot remove

- **WHEN** pruning finds a copy whose files cannot be removed because something still holds them
- **THEN** that copy is kept and the session holder still starts

#### Scenario: Another server's fresh copy is spared

- **WHEN** one server prunes while another server of the same build has just made a copy beside the usual one and has not yet started a holder from it
- **THEN** that copy is kept, and it is removed by a later prune once it is older than ten minutes and nothing runs from it

### Requirement: Preparing the holder runtime never deletes another server's fresh copy

On Windows, a new copy of the holder runtime SHALL be moved into place without removing anything at its destination. When another server of the build has just put a copy there, that copy SHALL be checked and used, and SHALL NOT be deleted.

#### Scenario: Two servers recover the same damaged copy

- **WHEN** two servers of one build find the same damaged copy, and one sets it aside and installs a new copy while the other is still copying
- **THEN** the other server uses the copy already installed, and leaves it untouched
