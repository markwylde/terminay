## MODIFIED Requirements

### Requirement: Path validation against project scope

The server SHALL validate the path against the canonical root of the project the request names and the final canonical filesystem scope before performing any file operation. It SHALL NOT resolve the project by searching open project roots, so a project nested inside another, or two projects sharing one root, never change which project validates the path. A project whose canonical root is the filesystem root (`/`) SHALL contain every path.

#### Scenario: Path outside the project scope

- **WHEN** a client requests a path that resolves outside the exact project's canonical scope
- **THEN** the request is rejected

#### Scenario: A file in a project nested inside another

- **WHEN** a file lies under the canonical root of a project that is itself inside another open project's canonical root, and the request names the nested project
- **THEN** the request resolves to the nested project and is not rejected as outside the connected project

#### Scenario: A request naming the enclosing project

- **WHEN** a file lies inside a nested open project's canonical root and the request names the enclosing project, whose root also contains the file
- **THEN** the request resolves against the enclosing project's root

#### Scenario: A project whose root is the filesystem root

- **WHEN** a project's canonical root is `/` and a client requests a file beneath it
- **THEN** the request resolves to that project

#### Scenario: A path contained by no project

- **WHEN** a client requests a canonical path that lies under no open project's root
- **THEN** the request is rejected
