## MODIFIED Requirements

### Requirement: A retried server setting update is applied once

When a live connection retries the same server setting update with a retained
command ID, the server SHALL apply it once and return the original outcome.
This holds while the original update is still waiting to be applied.

#### Scenario: A command is retried while the original is waiting

- **WHEN** one live connection sends the same server setting update twice with the
  same command ID before the first has been applied
- **THEN** the update is committed once and both requests receive the same
  revision
