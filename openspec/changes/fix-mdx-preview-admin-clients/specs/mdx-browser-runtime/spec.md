## MODIFIED Requirements

### Requirement: Authenticated project scope for runtime operations

Every runtime operation SHALL derive its project scope from the authenticated connection's scope and project claim; a project named in a request payload SHALL grant no authority on its own. A connection whose claims name a project SHALL reach only that project, with at least `read` scope. A connection without any scoping claim SHALL reach a hosted project only with `admin` scope. A runtime id SHALL be usable only by the client and project that compiled it.

#### Scenario: Unclaimed admin client previews a document

- **WHEN** an authenticated `admin` client without a project claim compiles an MDX document in a project the server hosts
- **THEN** the compilation succeeds and the client can read that runtime's resources and dispose it

#### Scenario: Claimed client previews its own project

- **WHEN** a connection with at least `read` scope whose claims name a project compiles a document in that project
- **THEN** the compilation succeeds

#### Scenario: Claimed client without read scope

- **WHEN** a connection with `none` scope whose claims name a project requests an operation on that project
- **THEN** the request is rejected

#### Scenario: Payload project identity alone

- **WHEN** a request names a project in its payload and comes from a connection without a project claim and below `admin` scope
- **THEN** the compile, resource or dispose request is rejected, no compilation or resource data is returned, and no runtime state is released

#### Scenario: Claim names another project

- **WHEN** a connection whose claims name one project requests a compile, resource or dispose on a different project, whatever its scope
- **THEN** the request is rejected, no compilation or resource data is returned, and no runtime state is released

#### Scenario: Malformed project claim

- **WHEN** a connection's claims carry a project identity that is not a non-empty string, or its claims are not an object, whatever its scope
- **THEN** the request is rejected

#### Scenario: Connection confined by another scoping claim

- **WHEN** an `admin` connection whose claims confine it to a terminal session, MCP principal, chat or bot execution, but name no project, requests an operation
- **THEN** the request is rejected

#### Scenario: Project not hosted

- **WHEN** an unclaimed `admin` client names a project the server does not host
- **THEN** the request is rejected

#### Scenario: Mismatched runtime id

- **WHEN** a client, including an `admin` client, references a runtime id owned by another client or project
- **THEN** the request is rejected
