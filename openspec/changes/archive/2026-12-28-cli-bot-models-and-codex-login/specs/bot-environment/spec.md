## MODIFIED Requirements

### Requirement: Device sign-in runs in the bot's own container

When the user presses Sign in under an agent's device sign-in, the server SHALL start the bot's container if it is stopped, and SHALL run the declared sign-in command in it as `bot`, with `HOME=/home/bot` and in `/home/bot`. The command SHALL run in a terminal shown in the Sign-in card, so the user sees its browser URL and either approves its device code in their browser or pastes the browser-returned authorization code into the terminal.

- **Config.** Before running the command, and before each session while the bot's sign-in is `device`, the host SHALL write the device sign-in's own bot config files in place of the agent's files of the same path.
- **The login stays in the bot.** The login the command saves SHALL stay in the bot's home volume. The server and client SHALL NOT read or display the login. Only an explicit ChatGPT sign-in copy as specified below may transfer it to another bot.
- **Outcome.** When the command exits successfully, the bot's sign-in SHALL become `device`. When it fails, or the user closes the terminal first, the bot's sign-in SHALL be unchanged.
- **Login check.** An agent's device sign-in MAY declare a status command that reports, offline, whether a login is in the bot's home. Before each session while the bot's sign-in is `device`, the server SHALL run it in the bot's container as `bot`, with `HOME=/home/bot`, and SHALL receive only its exit status. When it exits non-zero, the bot SHALL become Not signed in, and the session SHALL be refused with a reason that names Configure › Agent › Sign-in before the agent starts. When the check cannot run, the bot's sign-in SHALL be unchanged.
- **Sign out.** Signing out SHALL run the declared sign-out command in the bot's container as `bot`, and SHALL set the bot to Not signed in only after successful sign-out.
- **Deletion.** Deleting a bot with its home SHALL remove its login. Choosing another sign-in SHALL leave the saved login in the home until the user signs out.

#### Scenario: Codex signs in with ChatGPT

- **WHEN** a user chooses Sign in with ChatGPT for a Codex bot and approves the code in their browser
- **THEN** the bot's sign-in is `device`, its next session runs signed in, and the login is in that bot's home only

#### Scenario: Each bot signs in separately

- **WHEN** one Codex bot has signed in with ChatGPT and the user creates a second Codex bot
- **THEN** the second bot is Not signed in

#### Scenario: Sign-in abandoned

- **WHEN** the user closes the sign-in terminal before approving the code
- **THEN** the bot's sign-in is unchanged

#### Scenario: Sign out

- **WHEN** the user signs a Codex bot out
- **THEN** `codex logout` runs in that bot's container, and the bot is Not signed in

#### Scenario: Device login removed from the home

- **WHEN** a Codex bot signed in with ChatGPT has its home volume removed, and the user sends it a message
- **THEN** the message is refused with a reason that names Configure › Agent › Sign-in, Codex is not started, and the bot is Not signed in

#### Scenario: Recreate keeps the device login

- **WHEN** a user recreates the container of a Codex bot signed in with ChatGPT
- **THEN** its home volume is kept, and its next session runs signed in

### Requirement: Sign-in shows only the chosen way

The Sign-in setting SHALL be one card. Its choice SHALL list every way the agent declares, each saying whether it is ready on this bot: a token Saved or Not set, a device sign-in Signed in or Not signed in. Under the choice, the card SHALL show only the controls of the way that is chosen: for a device sign-in, its state, Sign in (Sign in again when it is the bot's sign-in), and Sign out only while it is the bot's sign-in, and the copy menu when a ChatGPT sign-in can be copied; for a token, its state and either its value field with Save, while no value is saved or one is being replaced, or Replace and Delete once a value is saved, with its copy menu beside Save or Replace; for Custom Provider, the controls Custom Provider sign-in describes. The controls of the ways not chosen SHALL NOT be shown. While the bot is not signed in and no way is chosen, the card SHALL show only the choice.

Choosing a token or a Custom Provider that is saved for this bot SHALL make it the bot's sign-in at once. Choosing any other way SHALL show its controls without changing the bot's sign-in: a token SHALL become the bot's sign-in when its value is saved or copied there, and a device sign-in when it completes or its copy succeeds. While the way shown is not the bot's sign-in, the card SHALL name the way the bot still signs in with.

#### Scenario: Only the chosen way is shown

- **WHEN** a user opens the Agent tab of a Claude Code bot that signs in with an API key
- **THEN** the Sign-in card shows the API key's state and controls, and shows no sign-in token field and no Sign in with Claude controls

#### Scenario: Choosing a way that is not ready

- **WHEN** a user chooses Sign-in token for a Claude Code bot that signs in with a saved API key, and no sign-in token is saved
- **THEN** the card shows the sign-in token's field, the bot still signs in with the API key, and saving a token there makes the sign-in token the bot's sign-in

#### Scenario: Choosing a saved token

- **WHEN** a user chooses API key for a Claude Code bot that signs in with a sign-in token and has an API key saved
- **THEN** the bot signs in with the API key from its next session, and the card shows only the API key's controls

#### Scenario: Choosing the device sign-in

- **WHEN** a user chooses Sign in with Claude for a Claude Code bot that signs in with an API key
- **THEN** the card shows Sign in, says the bot still signs in with the API key, and the bot's sign-in becomes Sign in with Claude only when that sign-in completes

#### Scenario: Sign out only for the sign-in in use

- **WHEN** a user chooses Sign in with Claude for a Claude Code bot that signs in with an API key
- **THEN** the card offers Sign in and no Sign out, so the API key sign-in cannot be cleared from there

#### Scenario: Other settings change during a sign-in

- **WHEN** the Sign in with Claude terminal is open on the Agent tab and the bot's model is changed
- **THEN** the terminal stays open and the way shown is still Sign in with Claude

#### Scenario: A new bot shows only the choice

- **WHEN** a user opens the Agent tab of a bot that is not signed in
- **THEN** the Sign-in card shows the choice, saying the bot is not signed in, and no token field or device sign-in controls until a way is chosen

## ADDED Requirements

### Requirement: Copy a ChatGPT sign-in between Codex bots

Under Sign in with ChatGPT, **Copy from another bot** SHALL offer only other built-in Codex bots signed in with ChatGPT on this server. The user SHALL confirm the source and destination. The server SHALL recheck both bots and home ownership. An offline helper SHALL install only a valid ChatGPT login as a private file. Login bytes SHALL stay out of client and server messages, logs and the vault. Only success SHALL select this sign-in.

#### Scenario: Confirm account access

- **WHEN** the user chooses a source bot
- **THEN** the confirmation names both bots and warns that refresh or revocation may require signing in again

#### Scenario: Copy a saved login

- **WHEN** the user confirms copying from another Codex bot that has signed in with ChatGPT
- **THEN** the destination uses the copied login for new sessions without another device flow and each home has its own file
- **AND** the source is unchanged and neither bot can access the other home

#### Scenario: Invalid source

- **WHEN** the source has signed out, has no readable ChatGPT login, belongs to another server or uses a different agent
- **THEN** the copy is refused and the destination keeps its sign-in
