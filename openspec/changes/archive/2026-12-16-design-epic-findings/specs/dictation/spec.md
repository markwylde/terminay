## MODIFIED Requirements

### Requirement: Dictation availability and invocation

The Command bar and the Desktop Terminal menu SHALL contain a **Start dictation** action. The default shortcut SHALL be `CmdOrCtrl+Shift+D` and SHALL be changeable through the normal shortcut settings. Dictation SHALL be available only when a live terminal is active and the selected client has microphone capability. Dictation SHALL remain opt-in and disabled until a provider and its required configuration are configured on the selected server.

#### Scenario: Starting dictation from the Command Bar

- **WHEN** a user invokes **Start dictation** from the Command bar, the Desktop Terminal menu, or the configured shortcut while a live terminal is active
- **THEN** Terminay begins a dictation request bound to that terminal

#### Scenario: No live terminal or no microphone capability

- **WHEN** no live terminal is active, or the selected client has no microphone capability
- **THEN** dictation is unavailable

#### Scenario: No provider configured

- **WHEN** the dictation provider or its required configuration is missing on the selected server
- **THEN** dictation is disabled

#### Scenario: Rebinding the shortcut

- **WHEN** a user changes the dictation shortcut in shortcut settings
- **THEN** the new binding starts dictation and `CmdOrCtrl+Shift+D` no longer does

#### Scenario: Custom provider without authentication

- **WHEN** OpenAI-compatible dictation is enabled with a valid endpoint URL and model and no API key
- **THEN** dictation is available without requiring a credential
