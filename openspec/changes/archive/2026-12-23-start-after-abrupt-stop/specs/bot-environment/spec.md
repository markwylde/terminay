## ADDED Requirements

### Requirement: A container starts again after an abrupt stop

A bot's container that is not running SHALL start again however its last run ended, including a kill or a host power loss that gave its services no chance to clean up. Before starting any desktop service, the container SHALL remove the desktop sockets, display lock and session bus address left by an earlier run, so that startup waits for the new services and no program is given the earlier run's session bus.

#### Scenario: Started after being killed

- **WHEN** a running bot's container is killed and the bot is then needed again
- **THEN** the same container starts, its desktop, browser and application launcher come up, and the bot reaches running without being recreated
