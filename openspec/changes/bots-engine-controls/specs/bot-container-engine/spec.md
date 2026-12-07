## ADDED Requirements

### Requirement: The engine summary names the socket in use

The full engine summary SHALL show a **Socket** row with the address of the engine in use, or of the pinned engine while it is unavailable, and SHALL keep the Engine row's availability. A long address SHALL wrap within the summary. The full summary SHALL stay visible, with its actions, while the image's last build failed.

#### Scenario: Docker at the standard socket

- **WHEN** a user opens Settings › Bots and the server uses Docker at `unix:///var/run/docker.sock`
- **THEN** the Engine row says Docker and Available, and the Socket row shows `unix:///var/run/docker.sock`

#### Scenario: Pinned engine stopped

- **WHEN** the pinned Podman engine at a long socket address is not running
- **THEN** the Engine row says unavailable and the Socket row shows the whole pinned address without horizontal scrolling

### Requirement: A socket the user names

The full engine summary SHALL offer **Use another socket**, which opens a socket path field inside the summary. A bare path SHALL be read as `unix://` plus that path. The server SHALL accept only an absolute local Unix socket path of at most 4096 characters without control characters, refusing anything else without contacting it, and SHALL probe it as it probes a discovered socket. A refusal SHALL be shown under the field, SHALL say why, and SHALL leave the current pin and engine unchanged.

#### Scenario: Naming a remote host

- **WHEN** a user enters `tcp://build-host:2375`
- **THEN** the field says bots need a local Unix socket, no request reaches the host, and the pin is unchanged

#### Scenario: Nothing listens

- **WHEN** a user enters `/tmp/nothing.sock` and no engine listens there
- **THEN** the field says nothing answered at that socket, and the current engine stays available

#### Scenario: Not allowed

- **WHEN** a user enters a socket the server account cannot open
- **THEN** the field says the server account is not allowed to use that socket

### Requirement: A named socket is pinned like a discovered one

An accepted named socket SHALL be pinned, establishing the engine identity marker when needed, and SHALL be kept across checks and server restarts. When a different engine is already pinned, the server SHALL change nothing and the summary SHALL ask the user to confirm the switch, naming the engine found there; the switch SHALL leave the old engine untouched. Naming the engine already pinned SHALL change nothing. Discovery SHALL include the pinned address, so a pinned named socket is offered for recovery like any other candidate. Naming a socket SHALL be refused while the image builds.

#### Scenario: Naming a Colima socket

- **WHEN** a user enters `/Users/ada/.colima/default/docker.sock` while Docker Desktop is pinned, and confirms switching to Docker
- **THEN** the server pins `unix:///Users/ada/.colima/default/docker.sock`, the engine is available, and Docker Desktop's containers are untouched

#### Scenario: First pin needs no confirmation

- **WHEN** nothing is pinned and the user enters a reachable Podman socket
- **THEN** it is pinned without a confirmation

#### Scenario: After a restart

- **WHEN** the server restarts with a named socket pinned that discovery does not otherwise find
- **THEN** the engine is available on that socket without another selection

#### Scenario: During a build

- **WHEN** the image is building and the user names a socket
- **THEN** the field says to wait for the build, and nothing changes

### Requirement: Rebuilding the bot image

While the engine is available, an image exists and no build runs, the full engine summary SHALL offer **Rebuild image**. It SHALL ask for confirmation, saying that the build starts from scratch and each bot moves to the new image before its next run. A rebuild SHALL build without the engine's layer cache and SHALL pull the base image again, refreshing the base system and anything not pinned by version. A rebuild SHALL be allowed up to 30 minutes. A rebuild requested while a build runs SHALL be refused. Its progress SHALL be reported as for any build, and a failed rebuild SHALL leave the previous image in use. While no image exists, the summary SHALL offer Build image instead.

#### Scenario: Fresh base image

- **WHEN** the image is built and current, and the user chooses Rebuild image and confirms
- **THEN** the build runs without cache and with a fresh base image, and the image is current when it finishes

#### Scenario: Rebuild fails

- **WHEN** a rebuild fails while pulling the base image
- **THEN** the build details show the failure, the previous image stays tagged, and bots keep running on it

#### Scenario: Not built

- **WHEN** no image exists
- **THEN** the summary offers Build image and not Rebuild image

### Requirement: Deleting the bot image

While the engine is available, an image exists and no build runs, the full engine summary SHALL offer **Delete image** as a danger action. It SHALL ask for confirmation, saying that the next bot to start builds the image again. The server SHALL refuse deletion while a build runs or while any container of this server's bots exists, running or stopped, and the refusal SHALL say which. Deletion SHALL remove only the `terminay-bot:local` tag without force, so the engine itself refuses to remove an image any container still uses, and SHALL NOT remove any container, home or volume. After deletion the image SHALL be reported as not built and no ready notice of an earlier build SHALL be shown.

#### Scenario: Freeing disk with no bot containers

- **WHEN** no bot container exists and the user chooses Delete image and confirms
- **THEN** the image is deleted, the summary says Not built, and bot homes are kept

#### Scenario: Bot containers exist

- **WHEN** a stopped bot still has its container and the user chooses Delete image
- **THEN** the server refuses, saying bot containers still use the image, and the image is kept

#### Scenario: During a build

- **WHEN** a build runs and a request to delete the image arrives
- **THEN** the server refuses, saying a build is running

#### Scenario: The next start builds it

- **WHEN** the image was deleted and a bot starts
- **THEN** the image is built and the bot starts on it

### Requirement: Engine controls need bot authority

Naming a socket, rebuilding and deleting the image SHALL require the same bot authority as other engine actions. A capability-scoped or read-only caller SHALL be refused. The compact engine summary shown above a bot's panels SHALL NOT offer them.

#### Scenario: Scoped caller

- **WHEN** a capability-scoped connection asks to delete the image
- **THEN** the request is refused as forbidden and the image is kept
