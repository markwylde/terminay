## ADDED Requirements

### Requirement: A reused extension identity is refused before it runs

The server SHALL refuse an npm or uploaded package whose manifest declares an extension id that an installed record holds for a different package name. It SHALL refuse it before any of the package's code runs, so the package never receives that id's data folder or secret scope. The refusal SHALL leave the installed extension's record and host as they were, and SHALL leave no installed slot for the refused package.

#### Scenario: Installed extension is running

- **WHEN** a package reusing the id of a running extension is confirmed for install
- **THEN** the install is refused as already owned by another package, none of its code runs, and the installed extension stays running and published

#### Scenario: Installed extension is not running

- **WHEN** a package reusing the id of a stopped extension is confirmed for install
- **THEN** the install is refused, none of its code runs, and the installed extension stays stopped with its record unchanged
