## ADDED Requirements

### Requirement: The daemon command controls account access

`terminay daemon account-access` SHALL show whether the server allows account access and who has asked, `account-access allow <code>` SHALL allow that account, and `account-access off` SHALL turn access off, each over the running server's owner-only socket in the same scopes as `daemon approvals`.

#### Scenario: Allowing by code

- **WHEN** an operator runs `terminay daemon account-access allow` with a listed code
- **THEN** that account is allowed and the command says so

#### Scenario: No running server

- **WHEN** no server accepts requests at the data root
- **THEN** the command fails and changes nothing
