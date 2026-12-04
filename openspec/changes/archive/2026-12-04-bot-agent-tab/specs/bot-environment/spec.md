## ADDED Requirements

### Requirement: Sign-in shows only the chosen way

The Sign-in setting SHALL be one card. Its choice SHALL list every way the agent declares, each saying whether it is ready on this bot: a token Saved or Not set, a device sign-in Signed in or Not signed in. Under the choice, the card SHALL show only the controls of the way that is chosen: for a device sign-in, its state, Sign in (Sign in again when it is the bot's sign-in), and Sign out only while it is the bot's sign-in; for a token, its state and either its value field with Save, while no value is saved or one is being replaced, or Replace and Delete once a value is saved, with its copy menu beside Save or Replace. The controls of the ways not chosen SHALL NOT be shown. While the bot is not signed in and no way is chosen, the card SHALL show only the choice.

Choosing a token that is saved for this bot SHALL make it the bot's sign-in at once. Choosing any other way SHALL show its controls without changing the bot's sign-in: a token SHALL become the bot's sign-in when its value is saved or copied there, and a device sign-in when it completes. While the way shown is not the bot's sign-in, the card SHALL name the way the bot still signs in with.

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

## MODIFIED Requirements

### Requirement: Bot sign-in choice

Each bot SHALL have a **Sign-in** setting on its Configure › Agent tab. It SHALL offer, from what the bot's agent declares:

- one option for each declared credential secret, such as a sign-in token or an API key, whose value the user enters for that bot;
- the agent's device sign-in, such as **Sign in with ChatGPT**, when the agent declares one.

A bot SHALL sign in only with its own credential. Terminay SHALL NOT read, detect, mount, or copy any login of the server account. A new bot SHALL be **Not signed in** until the user chooses a sign-in. While a bot is not signed in:

- its Agent tab and its agent status SHALL say Not signed in;
- sending it a message, or a trigger firing for it, SHALL be refused with `unavailable` and a message that names Configure › Agent › Sign-in;
- no session SHALL be created and no agent SHALL start.

A change of sign-in SHALL apply to sessions that start after it. A session SHALL record its sign-in. Each user message SHALL start a fresh execution using the current sign-in; earlier execution diagnostics SHALL retain their original sign-in metadata.

#### Scenario: New bot is not signed in

- **WHEN** a user creates a bot and sends it a message before choosing a sign-in
- **THEN** the message is refused with a reason that names Configure › Agent › Sign-in, and no session is created

#### Scenario: Claude Code options

- **WHEN** a user opens Sign-in for a Claude Code bot on any platform
- **THEN** it offers Sign in with Claude through its own sign-in terminal, a sign-in token from `claude setup-token`, and an API key

#### Scenario: Server account already signed in

- **WHEN** the server account is signed in to Codex and a user creates a Codex bot
- **THEN** the bot is Not signed in, and Terminay has not read the server account's `~/.codex`

### Requirement: Device sign-in runs in the bot's own container

When the user presses Sign in under an agent's device sign-in, the server SHALL start the bot's container if it is stopped, and SHALL run the declared sign-in command in it as `bot`, with `HOME=/home/bot` and in `/home/bot`. The command SHALL run in a terminal shown in the Sign-in card, so the user sees its browser URL and either approves its device code in their browser or pastes the browser-returned authorization code into the terminal.

- **Config.** Before running the command, and before each session while the bot's sign-in is `device`, the host SHALL write the device sign-in's own bot config files in place of the agent's files of the same path.
- **The login stays in the bot.** The login the command saves SHALL stay in the bot's home volume. Terminay SHALL NEVER read, copy, or display it, and SHALL NOT pass it to any other bot.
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

### Requirement: Tokens are kept in the vault and injected without arguments

A token SHALL be entered in a bot's Agent tab, and SHALL be kept in the server vault for that bot. Terminay SHALL pass a token only into the environment of the agent processes it starts for that bot. The server SHALL supply the value in the execution environment through the pinned local engine’s socket API; it SHALL NOT interpolate the value into a command or process argument.

Terminay SHALL NEVER put the value in process arguments, the container's configuration, the image, the volume, logs, diagnostics, or errors. It SHALL launch each agent with the declared bot config files and launch environment that keep the agent itself from writing the token to the bot's home or passing it to tool shells. The image SHALL provide `terminay-tool-shell`, which runs a command without the variables named in `TERMINAY_CREDENTIAL_VARIABLES`, and Terminay SHALL set that variable, for each agent it starts, to the names of the agent's declared credential variables, never their values. Copying a token to another bot SHALL be an explicit user action.

The agent and anything it runs act as the same user, so they can read the token from the agent's own process. The Agent tab and Settings SHALL say so where a token is entered.

#### Scenario: Claude Code with a sign-in token

- **WHEN** a Claude Code bot whose Sign-in is a sign-in token starts a session
- **THEN** the agent is signed in, and neither the host's process listing nor inspection of the container or the exec shows the token

#### Scenario: API key

- **WHEN** a user sets a Claude Code bot's Sign-in to API key and enters a key
- **THEN** its sessions use that key, and no other bot can use it

### Requirement: A token is copied only from a bot that has it saved

For the chosen token, **Copy from another bot** SHALL be a menu beside its Save, and SHALL list only other bots that run the same agent and have that token saved in the server vault. When no such bot exists, the copy control SHALL NOT be shown. Determining the list SHALL NOT resolve a secret value. A copy whose source has no saved token SHALL be refused with a message that says so and SHALL leave the destination unchanged.

#### Scenario: A bot using device sign-in is not offered

- **WHEN** the only other bot of the same agent uses a device sign-in and has no saved token
- **THEN** the token option shows no copy control

#### Scenario: A bot with the token is offered

- **WHEN** another bot of the same agent has the token saved
- **THEN** the token's copy list includes that bot, and copying saves the value for this bot

#### Scenario: The source lost its token

- **WHEN** a copy is requested from a bot that no longer has the token saved
- **THEN** the server refuses it with a message naming the missing token, and the destination is unchanged
