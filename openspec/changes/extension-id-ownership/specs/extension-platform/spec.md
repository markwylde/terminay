## ADDED Requirements

### Requirement: A retained extension identity belongs to the package that held it

When an extension's record is removed, including a withdrawn release built-in, the server SHALL durably keep the package name and sources (public npmjs, uploaded file or release built-in) that held its id. Removing an external override of a built-in SHALL keep the override's source in that claim. Reinstalling the package SHALL NOT narrow that claim. Release built-ins SHALL NOT be refused by it. It SHALL refuse an npm or uploaded package that declares that id unless both the package name and the source match, before any of the package's code runs, so the package never receives that id's data folder or secret references. The refusal SHALL name the package and sources that can use the retained data.

#### Scenario: A different package claims a retained id

- **WHEN** a package is confirmed for install with the id of an uninstalled extension held by a different package name
- **THEN** the install is refused, none of its code runs, and the retained data is unchanged

#### Scenario: An uploaded file claims the name of an npm package

- **WHEN** an uploaded archive naming the owning npm package declares its retained id
- **THEN** the install is refused

#### Scenario: A withdrawn built-in's id is claimed

- **WHEN** a release no longer ships a built-in and a different package declaring its id is confirmed for install
- **THEN** the install is refused

#### Scenario: The owning package returns

- **WHEN** the package that held the id is installed again from the same source
- **THEN** it is installed and receives its retained data

### Requirement: An installed package keeps its extension id

The server SHALL refuse an npm or uploaded package whose manifest declares an extension id that no installed record holds for that package name while an installed record holds another id for it. It SHALL refuse it before any of the package's code runs and leave the registry unchanged.

#### Scenario: A new version changes the id

- **WHEN** a new version of an installed package declaring a different id is confirmed for install
- **THEN** the install is refused and the package still has only its original record

## MODIFIED Requirements

### Requirement: Identity separation and namespacing

Package name and extension id SHALL be separate so repository or publisher
ownership can change without breaking persisted extension identities. Provider,
action, and form ids SHALL be namespaced by the immutable extension id. Unknown
manifest fields, duplicate identities, core-operation collisions, absolute or
escaping entry paths, symlinks, non-regular entrypoints, incompatible versions,
unsupported platform metadata, and unbounded collections SHALL fail validation
before import.

#### Scenario: Provider id collision

- **WHEN** two packages would register the same provider id, or a package
  collides with a core operation
- **THEN** validation fails closed before import

#### Scenario: Escaping entrypoint

- **WHEN** the declared entrypoint is absolute, escapes the package, is a
  symlink, or is not a regular file
- **THEN** validation fails before import
