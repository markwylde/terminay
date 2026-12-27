## MODIFIED Requirements

### Requirement: Needs you is shown on the trigger

The Triggers table row and the editor sheet of a trigger that is waiting for the user SHALL show a **Needs you** status in an attention tone, the stored reason and action, and a **Resume** control. The turned-off status SHALL take precedence over Needs you in the row's status. Resume SHALL also be offered while the trigger or its bot is disabled. Choosing Resume in the editor sheet SHALL read the triggers, their firings and the upcoming list again at once, and SHALL leave the sheet open with its unsaved changes intact. It SHALL NOT save them.

#### Scenario: Row shows the action

- **WHEN** a trigger is waiting for the user with the action "Add the support portal password to the bot's secrets"
- **THEN** its row shows Needs you, that action, and Resume

#### Scenario: Disabled and waiting

- **WHEN** a trigger waiting for the user is disabled
- **THEN** its row status shows Stopped, turned off and the row still offers Resume

#### Scenario: Resume in the sheet with unsaved changes

- **WHEN** a user rewrites the prompt in the sheet of a waiting trigger and chooses Resume
- **THEN** the sheet stays open with the rewritten prompt, its Needs you banner goes, and the trigger's stored prompt is unchanged
