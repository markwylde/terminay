## ADDED Requirements

### Requirement: Deleting a message keeps attachments still in use
Deleting a message, including a thread root together with its replies, SHALL NOT remove or invalidate an attachment that a remaining message references or that a staged upload whose token is still valid carries, even when the staged file has the same bytes as the deleted attachment. An attachment that neither holds SHALL be removed with the message. Deleting a message SHALL NOT stop expired staged uploads from being discarded at the bot's next attachment upload, post, prune or load.

#### Scenario: Re-staged file survives deleting its message
- **WHEN** a message carries a file, the user stages the same file again, and the message is deleted before the staged token is posted
- **THEN** posting the staged token succeeds
- **AND** the attachment operation returns the file's exact bytes

#### Scenario: Re-staged reply file survives deleting its thread
- **WHEN** a reply carries a file, the user stages the same file again, and the thread root is deleted before the staged token is posted
- **THEN** posting the staged token succeeds and the attachment operation returns the file's exact bytes

#### Scenario: Another message keeps the attachment
- **WHEN** two messages carry the same file and one of them is deleted
- **THEN** the attachment operation still returns the file's bytes for the remaining message

#### Scenario: Expired staging does not hold an attachment
- **WHEN** a message carries a file, the same file is staged, the staged token expires, and the message is then deleted
- **THEN** the file is removed and no longer counts toward storage
- **AND** posting the expired token is refused

#### Scenario: Unrelated expired staging is still discarded
- **WHEN** a message is deleted while a different staged upload has expired
- **THEN** the bot's next post discards the expired upload's file
