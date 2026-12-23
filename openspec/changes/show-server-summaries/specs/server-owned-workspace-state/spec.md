## MODIFIED Requirements

### Requirement: Browser connection-host persistence

Browser connection-host persistence SHALL follow the same ownership rule. Manager
storage SHALL contain only sanitized profiles, how the list shows each of them,
and each session's composition.
Origin-bound credentials, verified bundle caches, and ephemeral renderer state
SHALL remain partitioned by the exact server session origin.

#### Scenario: Manager storage contents

- **WHEN** the browser manager stores a remembered server
- **THEN** only a sanitized profile and its place, colour, icon and live status
  choice are stored, and credentials and bundle caches
  stay partitioned by that server's session origin

#### Scenario: Composition is not a workspace snapshot

- **WHEN** the browser manager stores a session's composition
- **THEN** it stores only the primary and attached connection identities, the
  attached view on each, and the tab order, and no workspace snapshot, project
  root, panel, or terminal state
