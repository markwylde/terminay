## ADDED Requirements

### Requirement: An install review states what the package asks for

The review shown before an npm or uploaded package is installed or updated SHALL
show the permissions the package requests, the dependencies its manifest
declares, and, when the server marks the package as third-party code, a
trusted-code warning naming the selected server. Declared dependencies are the
package's runtime, optional, and peer dependencies and its extension
dependencies. Package-supplied strings SHALL be bounded and stripped of control
and formatting characters, an over-long dependency list SHALL state how many
entries are not shown, and a list the client cannot accept SHALL fail the
preview rather than read as empty. A package that
requests no permission or declares no dependency SHALL be shown as such. The
review SHALL show audit counts only when an audit ran, and otherwise SHALL show
the audit as **Not checked**. The server SHALL report an audit that did not run
as absent.

#### Scenario: Package requests permissions

- **WHEN** a previewed package requests permissions and declares dependencies
- **THEN** the review lists each permission and each declared dependency with its range

#### Scenario: Package asks for nothing

- **WHEN** a previewed package requests no permission and declares no dependency
- **THEN** the review states that none are requested and none are declared

#### Scenario: No audit ran

- **WHEN** a preview carries no audit result
- **THEN** the server reports the audit as absent and the review shows **Not checked**, with no severity counts

#### Scenario: Audit ran

- **WHEN** a preview carries an audit result
- **THEN** the review shows its count for each severity

#### Scenario: Third-party package

- **WHEN** the previewed package is uploaded or is not in the official catalogue
- **THEN** the review warns that it is third-party trusted code with access to the named server's files and networks

#### Scenario: Very many dependencies

- **WHEN** a package declares more dependencies than the preview carries
- **THEN** the last entry states how many more are declared

#### Scenario: The server does not report these facts

- **WHEN** a preview comes from a server that does not read declared dependencies or audit results
- **THEN** the review shows the audit as **Not checked** and the dependencies as not reported
