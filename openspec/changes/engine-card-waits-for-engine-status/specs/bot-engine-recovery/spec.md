## MODIFIED Requirements

### Requirement: Individual bot views expose recovery
The bot header, Chat, Environment and Sessions SHALL expose shared engine status and relevant recovery actions. Unreachable engines SHALL offer Check again and instructions to start the engine. Changed identities SHALL offer Use this engine with confirmation. Missing images SHALL offer Build image; missing or outdated containers SHALL offer the relevant create or recreate action. No action SHALL implicitly accept a different engine identity. After explicit adoption, session preparation SHALL build a missing image and create missing owned environment resources with visible progress.

The engine card in a bot's views SHALL appear only for a known problem: the server's engine status says the engine is unavailable or the image is missing or failed, or a status read or engine action has failed. While no status has been read, the views SHALL NOT show the engine card or its **Check again** action, and SHALL NOT say that no engine exists. A shown card SHALL stay while an engine action started from it is running.

An environment that is not created, failed, or made from an out-of-date image SHALL be shown as an alert that names the bot and the condition, says what the action does, and carries that action as its primary button. The alert SHALL be a warning for not created and out of date, and an error for failed. When the action fails, its reason SHALL appear inside the same alert, and the alert SHALL stay until the environment's state changes. An engine name conflict SHALL be reported as a conflict with an existing container, with the way to resolve it.

#### Scenario: Engine reset at the saved address
- **WHEN** the saved address answers with a missing or different identity marker
- **THEN** the bot shows the identity-change reason and confirmed reselection action without mutating engine resources before confirmation

#### Scenario: Fresh bot after adoption
- **WHEN** a user starts a bot on an explicitly adopted empty engine
- **THEN** image build and environment creation are visible and the session can start without navigating away from the bot

#### Scenario: Environment not created
- **WHEN** a user opens a bot whose environment is not created on an available engine with a built image
- **THEN** a warning alert names the bot, says its environment is not created, and offers Create environment as its primary action

#### Scenario: Create fails
- **WHEN** a user chooses Create environment and the engine refuses
- **THEN** the alert stays, shows the refusal's reason inside itself, and still offers the action

#### Scenario: Opening a bot before its engine status arrives
- **WHEN** a user opens a bot's Chat and the engine status read has not yet answered
- **THEN** no engine card or **Check again** action is shown, and it stays hidden when the answer says the engine is available with a current image

#### Scenario: Engine status read fails
- **WHEN** the engine status read fails
- **THEN** the engine card shows the failure and offers **Check again**

#### Scenario: Check again after a failed read
- **WHEN** the card shows a failed status read and the user chooses **Check again**
- **THEN** the card stays while the check runs, and leaves only if the answer says the engine is available with a usable image
