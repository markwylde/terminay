## ADDED Requirements

### Requirement: A trigger can name a thread

A trigger MAY name a thread of its bot's message log by `threadId`, through the runtime tools that create and replace a trigger. The ID SHALL be that of a message in the bot's own log: naming a reply SHALL store its thread's root, and naming a missing or deleted message, an action entry or another bot's message SHALL be refused with nothing saved. A replacement that repeats the thread the trigger already has SHALL be accepted even when its root has since been deleted, and one that leaves it out SHALL remove it. `triggers_get` and `triggers_list` SHALL show it, and it SHALL count as part of the trigger's definition for its revision. The descriptions of `triggers_create` and `triggers_update` SHALL say what the thread is for. Saving, enabling or disabling a trigger in the Triggers tab SHALL keep its thread.

A firing, Run now included, SHALL use the thread its trigger had when the firing occurred as its execution's reply thread, as specified by bot-message-log. When the thread's root has been deleted, the run SHALL go on as one without a thread, and its posts and actions SHALL be top-level.

#### Scenario: Bot creates a trigger with a thread
- **WHEN** an execution calls `triggers_create` with a draft whose `threadId` is its message M
- **THEN** the trigger is created and `triggers_get` shows `threadId` M

#### Scenario: A reply is named
- **WHEN** a draft's `threadId` is a reply in thread M
- **THEN** the trigger is saved with `threadId` M

#### Scenario: Unknown thread
- **WHEN** a draft's `threadId` names a deleted message, an action entry or another bot's message
- **THEN** the call is refused and no trigger is created or changed

#### Scenario: Update after the root was deleted
- **WHEN** M has been deleted and an execution updates the trigger's prompt with a draft that repeats `threadId` M
- **THEN** the update is saved

#### Scenario: User edits the trigger
- **WHEN** the user changes the prompt of a trigger that names thread M in the Triggers tab and saves
- **THEN** the trigger still names thread M

#### Scenario: Run fires after its root was deleted
- **WHEN** M has been deleted and the trigger that names it fires
- **THEN** its execution starts, and its actions are recorded top-level
