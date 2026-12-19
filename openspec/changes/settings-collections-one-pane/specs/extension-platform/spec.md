## MODIFIED Requirements

### Requirement: Extensions section content

The Extensions section SHALL name the selected Terminay Server as the authority and list each built-in and installed extension with its state. An opened extension SHALL show its card: state, explicit update, compatibility and failure details, permissions and dependants. **Install extension…** in the page header SHALL open the install page, which offers **Install from npm…** and a package file. A session source's card SHALL show harness switches; a language server's, its languages and an enable toggle.

#### Scenario: Viewing extension state

- **WHEN** the user opens Extensions
- **THEN** the selected server is named as the authority, each built-in and installed extension is listed with its state, and **Install extension…** is in the page header

#### Scenario: Opening the install page

- **WHEN** the user presses **Install extension…**
- **THEN** the install page replaces the list and offers **Install from npm…** and installing a package file

#### Scenario: Viewing the built-in agents extension

- **WHEN** the user views the built-in agents extension's card
- **THEN** it shows switches for Claude Code, Codex, Grok, oh-my-pi, and Antigravity

#### Scenario: Viewing a language server extension

- **WHEN** the user views a language server extension's card
- **THEN** it shows the languages that extension serves and a per-extension enable
  toggle
