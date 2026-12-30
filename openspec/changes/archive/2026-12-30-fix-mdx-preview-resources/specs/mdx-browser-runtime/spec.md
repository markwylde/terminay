## MODIFIED Requirements

### Requirement: Authorized project resource identities

Imported styles and project assets SHALL use server-authorized project resource identities. Supported imported images, media and fonts SHALL load inside the isolated MDX preview under its existing sandbox and content security policy. The client SHALL NOT receive a raw host filesystem handle or gain a general `file://` origin.

#### Scenario: Importing a stylesheet or asset

- **WHEN** a document imports a project stylesheet or asset
- **THEN** it is served through a server-authorized project resource identity
- **AND** the client receives no raw host filesystem handle or general `file://` origin

#### Scenario: Loading imported resources on Desktop

- **WHEN** a Desktop user opens an MDX document that uses authorized local images, media and fonts in the Document live preview or the file viewer Preview
- **THEN** those assets load in the sandboxed preview under its existing content security policy

### Requirement: Host-neutral preview implementations

Preview hosting SHALL be one host-neutral interface with a Desktop and a web implementation, and both SHALL satisfy the same capability expectations for execution, networking, external and imported assets, storage isolation, JavaScript form submission, blocked navigation, blocked popups, and absence of Electron, preload, and parent authority. The preview component SHALL accept only compiled bytes and in-memory resource data and SHALL NOT accept a filesystem path.

#### Scenario: Same expectations on both hosts

- **WHEN** the same preview is exercised on the Desktop and web implementations
- **THEN** both satisfy the same execution, networking, asset, storage-isolation, form, navigation, popup, and withheld-authority expectations

#### Scenario: Path offered to the preview component

- **WHEN** a caller attempts to give the preview component a filesystem path instead of compiled bytes and in-memory resource data
- **THEN** the interface does not accept it
