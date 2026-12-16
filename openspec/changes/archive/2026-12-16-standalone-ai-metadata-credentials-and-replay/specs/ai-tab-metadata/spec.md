## MODIFIED Requirements

### Requirement: Identical generation behaviour on every server

A Terminay Server embedded in Desktop and a standalone Terminay Server SHALL resolve the generation target, check its metadata revision, and apply the resulting mutation through the same server implementation, and SHALL produce the same results and errors for the same request. Without a metadata credential configured, every server SHALL run an enabled CLI provider with the provider's own sign-in, and SHALL build context from the target terminal's server-owned output.

#### Scenario: Standalone server generates a title

- **WHEN** a client connected to a standalone Terminay Server with an enabled provider invokes **Set tab title with AI**
- **THEN** the terminal's canonical title is replaced with the generated title

#### Scenario: Embedded server generates a title

- **WHEN** a Desktop client using its embedded server invokes **Set tab title with AI**
- **THEN** the terminal's canonical title is replaced with the generated title

#### Scenario: Standalone server runs an enabled CLI provider with its own sign-in

- **WHEN** a standalone Terminay Server with Codex enabled and no metadata credential configured receives a title or note request for Codex
- **THEN** the Codex CLI runs on the server machine with the provider's own sign-in and its answer becomes the generated text
- **AND** no credential kept for dictation is resolved or placed in the provider's environment

#### Scenario: Standalone server lists an enabled provider's models

- **WHEN** a client asks a standalone Terminay Server with Codex enabled for Codex's models
- **THEN** model discovery runs with the provider's own sign-in

#### Scenario: Standalone context carries only the target terminal's output

- **WHEN** a standalone Terminay Server generates text for a terminal that has printed output while another terminal has printed other output
- **THEN** the context sent to the provider contains the target terminal's recent output with control sequences stripped and within the context bounds
- **AND** it contains nothing from the other terminal
