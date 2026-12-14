## ADDED Requirements

### Requirement: Startup cleanup is confirmed per bot

The server SHALL confirm startup cleanup of leftover session process groups per bot container. Only a bot whose cleanup is unconfirmed SHALL be refused, and each message or firing it receives SHALL retry only its own cleanup. A confirmed bot's container SHALL NOT be swept again before the next server start. An unavailable engine, or leftover helper containers that cannot be removed, SHALL refuse every bot until a retry succeeds.

#### Scenario: One bot's failed startup cleanup does not refuse another bot

- **WHEN** the server starts with bots A and B running, and ending the session process groups in B's container fails
- **THEN** A admits new messages and trigger firings, and B refuses them with a reason naming the unconfirmed cleanup and the container engine

#### Scenario: Retrying one bot's cleanup leaves other containers alone

- **WHEN** B's startup cleanup has failed and B is sent further messages
- **THEN** each message retries ending the session process groups in B's container only, and A's container is not swept again

#### Scenario: A bot recovers when its own cleanup is confirmed

- **WHEN** B's startup cleanup has failed, the engine recovers, and B is sent a message
- **THEN** B's leftover session process groups are ended, B is no longer refused, and the message runs without a server restart

#### Scenario: A retry reads the container's current state

- **WHEN** B's startup cleanup has failed and B's container is then stopped or removed before B is sent a message
- **THEN** B's cleanup is confirmed without running anything in a container, and the message runs; a container that is paused, not managed for B, or cannot be read keeps B refused

#### Scenario: Concurrent messages share one retry

- **WHEN** B's startup cleanup has failed and B is sent two messages at the same time
- **THEN** B's cleanup is retried once for both

#### Scenario: Engine unavailable at startup refuses every bot

- **WHEN** the server starts while the container engine is unavailable, and a bot is sent a message after the engine recovers
- **THEN** every bot is refused while the engine is unavailable, and the retry ends the leftover session process groups of each bot not yet confirmed before admitting the message

#### Scenario: A confirmed bot stays confirmed through a server-wide retry

- **WHEN** A's startup cleanup is confirmed, leftover helper containers cannot be removed, and later retries run while the engine is unavailable and then after it recovers
- **THEN** every bot is refused until helper removal succeeds, and A's container is not swept again

#### Scenario: Failure follow-ups resume per bot

- **WHEN** the server starts with pending failure follow-ups for A and B, and B's startup cleanup fails
- **THEN** A's follow-ups resume when startup reconciliation finishes, and B's resume once B's cleanup is confirmed
