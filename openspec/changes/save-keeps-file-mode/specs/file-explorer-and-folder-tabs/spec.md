## ADDED Requirements

### Requirement: Creating a file works for every name and gets the default mode

Creating a file from the file explorer SHALL succeed for every file name the filesystem accepts, and SHALL leave no temporary file beside it. A created file SHALL get the permissions a newly created file gets for the server's user: read and write for everyone, less the server's umask.

#### Scenario: Creating a file with a name near the platform's limit

- **WHEN** a user creates a file whose name is 240 bytes long
- **THEN** the file is created with its content and no temporary file is left beside it

#### Scenario: Created file mode follows the umask

- **WHEN** a user creates a file on a server whose umask is 022
- **THEN** the file's mode is 0644
