## ADDED Requirements

### Requirement: Installation through a symbolic link keeps the link

When a provider configuration path is a symbolic link, every configuration write (install, replace, repair, and uninstall) SHALL write the content to the file the link resolves to and SHALL leave the link, and every link in a chain of links, in place. The atomic temporary file SHALL be created beside that file and SHALL replace it, keeping its permissions. A link whose target does not exist SHALL have its target, and any missing folder above it, created, but not a missing folder that a later `..` in the link steps back out of, which fails the write; a linked candidate file counts as existing even when its target does not. A path that cannot be resolved, such as a link loop, or that resolves to something other than a regular file, SHALL fail the write and leave the path unchanged.

#### Scenario: Linked configuration

- **WHEN** a provider configuration path is a symbolic link to a file in another folder and Terminay writes it
- **THEN** the target holds the new content with its permissions unchanged, the path is still a symbolic link with the same link text, and no temporary file is left

#### Scenario: Chain of links

- **WHEN** the path links, with relative link text, to another link
- **THEN** the final target is written and both links are unchanged

#### Scenario: Uninstall through a link

- **WHEN** a user removes the registration from a linked configuration
- **THEN** the entry is removed from the target and the path is still a symbolic link

#### Scenario: Dangling link

- **WHEN** the link's target and its folder do not exist
- **THEN** the target is created and the path is still a symbolic link

#### Scenario: Link stepping back out of a missing folder

- **WHEN** a link's target is reached through a missing folder followed by `..`
- **THEN** the write fails, and no folder is created and no file is changed

#### Scenario: Dangling OpenCode candidate

- **WHEN** `opencode.jsonc` is a symbolic link whose target does not exist and the user installs
- **THEN** the target is created and no `opencode.json` is created

#### Scenario: Missing configuration

- **WHEN** nothing exists at the path
- **THEN** a regular file is created there

#### Scenario: Link loop

- **WHEN** the path's links form a loop
- **THEN** the write fails and the link is unchanged

#### Scenario: Link to a folder

- **WHEN** the path links to something other than a regular file
- **THEN** the write fails and the link and its target are unchanged
