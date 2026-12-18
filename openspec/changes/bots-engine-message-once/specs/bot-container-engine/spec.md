## MODIFIED Requirements

### Requirement: The engine summary names the socket in use

The full engine summary SHALL show a **Socket** row with the address of the engine in use, or of the pinned engine while it is unavailable, and SHALL keep the Engine row's availability. A long address SHALL wrap within the summary. The full summary SHALL stay visible, with its actions, while the image's last build failed.

#### Scenario: Docker at the standard socket

- **WHEN** a user opens Settings › Bots and the server uses Docker at `unix:///var/run/docker.sock`
- **THEN** the Engine row says Docker and Available, and the Socket row shows `unix:///var/run/docker.sock`

#### Scenario: Pinned engine stopped

- **WHEN** the pinned Podman engine at a long socket address is not running
- **THEN** the Engine row says Stopped and Podman, and the Socket row shows the whole pinned address without horizontal scrolling
