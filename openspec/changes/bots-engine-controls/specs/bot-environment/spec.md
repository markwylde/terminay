## MODIFIED Requirements

### Requirement: Containers follow the current image

A bot's container is out of date when it was made from a different image fingerprint, runs an image other than the current `terminay-bot:local`, or runs under a different AppArmor choice, than the server would give a new container now. Image IDs SHALL be compared with or without their `sha256:` prefix as the same ID. When the current fingerprint, image ID or AppArmor choice cannot be determined, including while no image exists, the container SHALL NOT be treated as out of date.

An out-of-date container SHALL be updated as follows:

- if it is stopped, it SHALL be recreated from the current image when it next starts, including by Restart;
- if it is running and a run is about to start while that run is the bot's only running session and no shell or desktop is open (the desktop preview beside Chat does not count), the current image SHALL first be built if needed, and the container SHALL then be recreated from it before the run, without stopping that run and without asking for confirmation;
- if that build fails, the bot SHALL keep its running container, the run SHALL proceed on it, and the failure SHALL be shown on the image;
- otherwise it SHALL keep running, and its Environment › Overview SHALL show that an update is ready and installs before its next run, with **Update now**, which recreates the container when the user chooses to.

Recreating a container SHALL create it with the bot's current resource limits, so a pending limits change is applied by any recreation. The update notice SHALL be derived from the bot's own container, never from whether the shared image is out of date. An image that is only out of date SHALL NOT be presented as a container engine problem. The engine status SHALL be shown above a bot's Chat and Configure panels only when the engine is unavailable or the image is missing or failed to build.

When the user chooses Recreate or Update now for a running bot whose session is running, Terminay SHALL first ask the user to confirm, and SHALL then stop that session. Recreating SHALL succeed when one of the bot's containers is already being removed by the engine, and SHALL fail without creating a new container when an old one cannot be removed.

#### Scenario: Rebuilt while stopped

- **WHEN** the image is rebuilt while a bot is stopped and the bot then starts
- **THEN** its container is recreated from the new image and its home is unchanged

#### Scenario: Rebuilt while running and idle

- **WHEN** the image is rebuilt while a bot is running with no shell or desktop open, and a run then starts
- **THEN** its container is recreated from the new image before the run, its home is unchanged, and the run proceeds without being stopped or asking for confirmation

#### Scenario: Rebuilt while running

- **WHEN** the image is rebuilt while a bot is running with its shell or desktop open, or with another run in progress
- **THEN** the bot keeps running on its old container, its Overview shows that an update is ready with Update now, and no container engine card is shown

#### Scenario: Chat open with its desktop preview

- **WHEN** a user sends a message from a bot's Chat, whose context rail shows the desktop preview, while the bot's running container is out of date and no shell or desktop is open
- **THEN** the container is recreated from the current image before the run, and the preview reconnects to the new container

#### Scenario: Update build fails

- **WHEN** an idle running bot's container is out of date, a run starts, and the image build fails
- **THEN** the run proceeds on the old container, the bot is not marked failed, and the image shows its build failure

#### Scenario: Another bot already rebuilt the image

- **WHEN** one bot's start has rebuilt the shared image and a second bot is still running on a container from the old image
- **THEN** the second bot's Overview still shows that an update is ready

#### Scenario: AppArmor choice changed

- **WHEN** the server's AppArmor choice for new containers changes while a bot runs on a container made under the old choice
- **THEN** the bot's container is out of date and is updated as above

#### Scenario: Restart applies an update

- **WHEN** a user restarts a running bot whose container is out of date
- **THEN** the container is stopped, recreated from the current image, and started, with its home unchanged

#### Scenario: Pending limits applied by an update

- **WHEN** a bot has a pending limits change and its container is recreated by an update
- **THEN** the new container runs with the new limits and the pending-limits notice disappears

#### Scenario: Recreate while Files is open

- **WHEN** a user recreates a bot while its Files tab is open
- **THEN** the Files helper is closed, the container is recreated from the current image, and no conflict is reported

#### Scenario: Clean rebuild with the same fingerprint

- **WHEN** a clean rebuild produces a new image with the same fingerprint, and an idle running bot then runs
- **THEN** its container is recreated on the new image before the run, with its home unchanged

#### Scenario: Image ID unknown

- **WHEN** the engine cannot report the current image's ID
- **THEN** no container is treated as out of date because of its image
