## ADDED Requirements

### Requirement: An unavailable engine is explained once

While a server's container engine is unavailable, Settings › Bots SHALL explain why in one message of full sentences, each ending in a full stop, that says what is wrong and, where the user can act, what to do, and SHALL NOT repeat any of it. The Bots section's banner and a bot's recovery card SHALL give the same explanation. When several engines are available and none is chosen, each SHALL ask the user to choose one.

#### Scenario: No engine installed
- **WHEN** a user opens Settings › Bots for a server with neither Docker nor Podman
- **THEN** the card says "No container engine was found. Install Docker or Podman, then check again." and nothing more

#### Scenario: Several engines and no choice
- **WHEN** Docker and Podman are both running on the server and neither has been chosen
- **THEN** the card and the Bots section's banner ask the user to choose one, and neither says an engine is not running

#### Scenario: No reason known
- **WHEN** the server reports its engine unavailable without a reason
- **THEN** the card says the container engine cannot be used and to check again

### Requirement: The Engine row names what an unavailable engine needs

While a server's container engine is unavailable, the Engine row SHALL show a product status word with its mark: Stopped when the engine is not running, Failed when the platform cannot run bots, a running engine could not be used or no reason is known, and otherwise Needs you, with what to do. It SHALL NOT call the engine Offline. The row's value SHALL be the engine's name when one is chosen, "None found" when no engine was found, and "None in use" otherwise.

#### Scenario: No engine installed
- **WHEN** a user opens Settings › Bots for a server with neither Docker nor Podman
- **THEN** the Engine row says "Needs you, install an engine" and "None found"

#### Scenario: Chosen engine not running
- **WHEN** the server's chosen engine is Podman and it is not running, whether or not its socket still exists
- **THEN** the Engine row says Stopped and Podman

#### Scenario: Several engines and no choice
- **WHEN** Docker and Podman are both running on the server and neither has been chosen
- **THEN** the Engine row says "Needs you, choose an engine" and "None in use"

#### Scenario: A running engine that fails
- **WHEN** Docker is the only engine, is running, and refuses what Terminay needs before it is chosen
- **THEN** the Engine row says Failed, and neither it nor the message says the engine is not running

#### Scenario: Unsupported platform
- **WHEN** the server's platform cannot run bots
- **THEN** the Engine row says "Failed, unsupported platform"
