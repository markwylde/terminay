## ADDED Requirements

### Requirement: Same-size resize suppression compares against the latest requested size

Terminay Server SHALL suppress a resize request only when its columns and rows
equal the size most recently requested for that session, whether or not the PTY
has finished applying it. A size that differs from that most recent request
SHALL be delivered to the PTY even while an earlier resize is in flight.

#### Scenario: Resize reversed while a resize is in flight

- **WHEN** a session at 80 by 24 is resized to 100 by 30 and, before that resize completes, is resized back to 80 by 24
- **THEN** both resizes are delivered to the PTY in request order and the PTY and canonical dimensions end at 80 by 24

#### Scenario: Repeated applied size is suppressed

- **WHEN** a resize repeats the size most recently requested and already applied
- **THEN** the PTY is not resized again

#### Scenario: Repeated in-flight size is suppressed

- **WHEN** a resize repeats the size most recently requested while that resize is still in flight
- **THEN** the PTY is not resized again

### Requirement: The canonical dimensions follow the size the PTY applied

The session's canonical dimensions, and the dimensions an attachment is told,
SHALL be the size the PTY last applied. When a resize is rejected, or is
overtaken by a newer request that then fails, the canonical dimensions and the
same-size comparison SHALL fall back to the size the PTY actually holds, so a
later resize for a different size is still delivered.

#### Scenario: Rejected resize can be retried

- **WHEN** a resize request fails at the PTY and the same size is requested again while the PTY holds a different size
- **THEN** the retry is delivered to the PTY rather than suppressed as a repeat

#### Scenario: A resize overtaken by a failing one

- **WHEN** a resize succeeds, a newer resize is requested, and the newer resize then fails
- **THEN** the canonical dimensions and the same-size comparison are the size that succeeded, not the size from before it
