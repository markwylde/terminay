## ADDED Requirements

### Requirement: Extensions wording names the server in a sentence

Where the Extensions section puts the label a server reports for itself inside a sentence, a button or a message, the label "This server" SHALL be written "this server", and any other label SHALL be written exactly as the server reports it.

#### Scenario: Reading the install page

- **WHEN** a user opens the install page on a server that reports the label "This server"
- **THEN** the security note reads "They run on this server and can access files and networks available to that server account." and the package file row reads "Upload a .tgz package (maximum 12 MiB) to this server."

#### Scenario: Reviewing and installing a package

- **WHEN** a user reviews and installs a package on a server that reports the label "This server"
- **THEN** the review says "Review this exact package before running it on this server.", its button is **Install on this server**, the progress message says "Working on this server…", and the message afterwards says the package was installed on this server

#### Scenario: Reviewing an update

- **WHEN** a user reviews an update to an installed extension on a server that reports the label "This server"
- **THEN** its button is **Update on this server**, and the message afterwards says the package was updated on this server

#### Scenario: Another label

- **WHEN** a server reports the label "Build Box"
- **THEN** the security note reads "They run on Build Box and can access files and networks available to that server account."
