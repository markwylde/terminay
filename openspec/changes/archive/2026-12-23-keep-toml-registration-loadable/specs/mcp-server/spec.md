## ADDED Requirements

### Requirement: TOML registration keeps the client configuration loadable

For Codex and Grok, Terminay SHALL find its entry by the key path `mcp_servers.terminay` however a table header spells it. Uninstall SHALL remove that table and all its sub-tables. Terminay SHALL NOT write a file that does not parse as TOML.

#### Scenario: Uninstall with sub-tables

- **WHEN** `~/.codex/config.toml` holds Terminay's entry and `[mcp_servers.terminay.tools.list_terminals]`, before or after it, and the user uninstalls
- **THEN** both tables are removed and every other table and string is kept

#### Scenario: Sub-tables with no entry

- **WHEN** only `mcp_servers.terminay.*` tables remain, launching nothing, and uninstall runs
- **THEN** they are removed

#### Scenario: Header with a comment or quoted key

- **WHEN** an otherwise current entry's header is `[mcp_servers."terminay"]` or ends in a `#` comment
- **THEN** it counts as installed, and installing adds no second table

#### Scenario: Replacing an entry with sub-tables

- **WHEN** the user replaces an entry that has `.env` and `.tools` sub-tables with one that sets `env`
- **THEN** `env` is defined once and the `.tools` sub-tables are kept

#### Scenario: Result would not parse

- **WHEN** installing or uninstalling in `$GROK_HOME/config.toml` would produce invalid TOML
- **THEN** the file is left unchanged and the action reports the reason

### Requirement: An unreadable TOML registration is reported, not rewritten

For Codex and Grok, a file that does not parse for any reason but a repeated entry table, or that defines `mcp_servers.terminay` with inline or dotted keys or an array of tables, SHALL be reported as `unavailable`. The message SHALL NOT quote the file's contents.

#### Scenario: Duplicated table

- **WHEN** the file holds two `[mcp_servers.terminay]` tables
- **THEN** the entry is reported changed, uninstall removes it only if every copy is current, and an explicit replace leaves one table

#### Scenario: Inline entry

- **WHEN** the server is defined as `terminay = { ... }` under `[mcp_servers]`
- **THEN** the client is reported `unavailable` and uninstall does not report it removed
