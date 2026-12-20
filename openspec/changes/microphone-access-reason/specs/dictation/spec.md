## ADDED Requirements

### Requirement: The Microphone setting says why it is off and offers access
The Microphone setting SHALL be off until this client has microphone access, and SHALL then say why and how to fix it as a reason, never as an error. **Allow access** SHALL sit with that reason as the only action, except where the page cannot reach microphones and pressing it could do nothing. With access, the setting SHALL list the microphones and offer **Refresh** with its help instead.

#### Scenario: Access not granted yet
- **WHEN** a user opens Settings › AI on this device before microphone access is granted
- **THEN** Microphone is dimmed and its reason says access has not been granted yet and to allow access to choose a microphone
- **AND** the reason is neither red nor dimmed, the choice has no error border, **Allow access** sits with the reason, and Refresh is not shown

#### Scenario: Unnamed microphones before access
- **WHEN** the browser lists microphones without names because access has not been granted
- **THEN** Microphone stays off with the same reason

#### Scenario: Access blocked
- **WHEN** the user presses **Allow access** and the platform or the host refuses
- **THEN** the reason says access is blocked and what to check, and **Allow access** stays beside it

#### Scenario: No microphone connected
- **WHEN** the user presses **Allow access** and no microphone exists
- **THEN** the reason says no microphone was found and to connect one, does not say access is blocked, and **Allow access** stays beside it

#### Scenario: Microphone in use
- **WHEN** the user presses **Allow access** and the platform cannot read the microphone
- **THEN** the reason says to close other apps that use it, and **Allow access** stays beside it

#### Scenario: Access allowed
- **WHEN** access is granted, by pressing **Allow access** or before Settings opened
- **THEN** Microphone can be used and lists the microphones by name, **Allow access** is not shown, and **Refresh** sits with the help

#### Scenario: Microphones cannot be reached
- **WHEN** Settings is open in a page whose browser offers no microphones to it
- **THEN** the reason says so and how to reach them, and **Allow access** is not offered

#### Scenario: Refreshing keeps access
- **WHEN** access is allowed and the user presses **Refresh**
- **THEN** Microphone stays usable while it looks again
- **AND** if no microphone is left, it stays usable and its help says none was found

#### Scenario: The chosen microphone is gone
- **WHEN** access is allowed and the saved microphone is no longer listed
- **THEN** Microphone stays usable, says as an error that the selected microphone is no longer available, and offers **Refresh** beside it

#### Scenario: Access taken away
- **WHEN** access was allowed, the user takes it away in the browser and presses **Refresh**
- **THEN** Microphone is off again with its reason, and **Allow access** sits with it

#### Scenario: A saved microphone without access
- **WHEN** a microphone is saved and this client has no access
- **THEN** the dimmed box says Saved microphone, not System default
