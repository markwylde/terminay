## ADDED Requirements

### Requirement: Session-origin bundle cache is best-effort and pruned

A direct browser session SHALL launch a verified workspace bundle whether or not the browser stores it. Storing the bundle in the session origin's Cache Storage SHALL NOT delay or fail the launch, and SHALL report its outcome as a result that never rejects. The session origin SHALL keep at most its active bundle and the bundle being stored, and SHALL NOT delete another origin's bundle or a cache it does not own. Archive verification SHALL gate the launch.

#### Scenario: Storage quota does not block the launch

- **WHEN** Cache Storage rejects the bundle write with a quota error
- **THEN** the verified bundle launches, the write reports failure, no partial cache remains, and the previously active bundle is still active

#### Scenario: Older bundles of the session origin are pruned

- **WHEN** a session origin stores a newer bundle after earlier ones
- **THEN** only the newest bundle's cache remains for that origin, and the bundle caches of other origins, including one whose origin extends this origin's name, are kept

#### Scenario: A full origin frees space before writing

- **WHEN** stale bundle caches fill the origin's quota and a new bundle is stored
- **THEN** the stale caches are deleted before the write, the active bundle is kept until the new one is published, and the new bundle is stored

#### Scenario: The active bundle is not rewritten

- **WHEN** a session launches the bundle that is already active
- **THEN** nothing is written and the active bundle stays complete

#### Scenario: Missing Cache Storage does not block the launch

- **WHEN** the browser offers no Cache Storage
- **THEN** the verified bundle launches

#### Scenario: An unverified archive fails the launch

- **WHEN** the session receives an archive that fails verification
- **THEN** the launch fails and nothing is stored
