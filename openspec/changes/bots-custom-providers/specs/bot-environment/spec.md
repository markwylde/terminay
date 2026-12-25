## ADDED Requirements

### Requirement: Custom Provider sign-in

Sign-in SHALL offer **Custom Provider** to every Claude Code and Codex bot, taking a Base URL, with OpenRouter's address for that agent as the placeholder, and an API key. Saving both SHALL make it the bot's sign-in. The card SHALL say which API the provider must offer and that the address must be reachable from the bot's container.

#### Scenario: Saving a provider

- **WHEN** a user chooses Custom Provider, enters a Base URL and an API key and saves
- **THEN** the bot signs in with that provider and the card shows the Base URL and a hidden key

#### Scenario: Saving with a field empty

- **WHEN** a user presses Save with no Base URL or no key
- **THEN** the card says what is missing and nothing is sent

### Requirement: Custom Provider Base URL is a plain web address

The Base URL SHALL be an `http` or `https` address of at most 2048 characters with no user name, password, query or fragment. A trailing slash SHALL be dropped.

#### Scenario: Address that cannot be used

- **WHEN** a user saves a Base URL that is not `http` or `https`, or that holds a password
- **THEN** the save is refused with the reason and nothing is stored

### Requirement: Custom Provider key stays with its address

The API key SHALL be kept in the server vault for that bot and for the Base URL it was entered with. Terminay SHALL send it only to that address and SHALL NEVER return it to a client or put it in logs, errors or process arguments. A key saved for one address SHALL NOT be used for another, and saving a key for a new address SHALL delete the earlier one.

#### Scenario: Another address without a key

- **WHEN** a client asks to sign a bot in to an address no key is saved for
- **THEN** it is refused and no request is made to that address

#### Scenario: A new address

- **WHEN** a user saves another Base URL with a key
- **THEN** the earlier address's key is deleted

### Requirement: A saved Custom Provider can be replaced, deleted and copied

The card SHALL offer Replace and Delete for a saved provider, and Copy from another bot when another bot of the same agent has one saved, which copies the Base URL with the key. Deleting the provider in use SHALL leave the bot not signed in. Changing the bot to an agent with another kind of address, and deleting the bot, SHALL delete its provider and key.

#### Scenario: Copying from a peer

- **WHEN** a user copies the provider of another bot of the same agent
- **THEN** this bot has the same Base URL and its own copy of the key, and signs in with it

#### Scenario: Deleting the provider in use

- **WHEN** a user deletes the saved provider of a bot that signs in with it
- **THEN** the key is gone and the bot is Not signed in with no chosen model

#### Scenario: Changing from Claude Code to Codex

- **WHEN** a Claude Code bot with a Custom Provider is changed to Codex
- **THEN** the bot is Not signed in and the provider and its key are deleted

### Requirement: Custom Provider model lookup

While a bot signs in with a Custom Provider, its Model setting SHALL be in the Sign-in card as a searchable list of the models the provider lists, whichever their maker. The server SHALL read the list with the saved key. When the list cannot be read or is empty, the card SHALL say why, offer to try again and let the user enter a model ID.

#### Scenario: Choosing any model

- **WHEN** a provider lists `qwen/qwen3-coder` and the user searches for it and chooses it
- **THEN** the bot's next session runs with `qwen/qwen3-coder`

#### Scenario: The list cannot be read

- **WHEN** the provider refuses the key
- **THEN** the card says the provider refused it, offers to try again, and accepts a typed model ID

### Requirement: Model list requests are bounded

The model list request SHALL NOT follow redirects, SHALL end after 20 seconds, SHALL read at most 8 MiB, and SHALL return at most 2000 well-formed model ids. A failure SHALL report only a fixed reason or the HTTP status, never the response body.

#### Scenario: Redirecting provider

- **WHEN** the provider answers the model list request with a redirect
- **THEN** Terminay does not follow it and reports that the models could not be read

### Requirement: A Custom Provider bot needs a chosen model

A Custom Provider has no Default model. Until a model is chosen, the bot's sessions SHALL be refused with a reason that says to choose one under Sign-in, and the bot SHALL be shown as having no model chosen. Changing the sign-in to or from a Custom Provider, or its Base URL, SHALL clear the chosen model; replacing the key for the same address SHALL keep it.

#### Scenario: No model chosen

- **WHEN** a message is sent to a bot with a Custom Provider and no model
- **THEN** it is refused with a reason that says to choose a model, and no agent starts

#### Scenario: Replacing the key

- **WHEN** a user replaces the key of the same Base URL
- **THEN** the chosen model stays

## MODIFIED Requirements

### Requirement: Bot sign-in choice

Each bot SHALL have a **Sign-in** setting on its Configure › Agent tab. It SHALL offer, from what the bot's agent declares:

- one option for each declared credential secret, such as a sign-in token or an API key, whose value the user enters for that bot;
- the agent's device sign-in, such as **Sign in with ChatGPT**, when the agent declares one;
- **Custom Provider**, for every Claude Code and Codex bot (see Custom Provider sign-in).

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
- **THEN** it offers Sign in with Claude through its own sign-in terminal, a sign-in token from `claude setup-token`, an API key, and Custom Provider

#### Scenario: Server account already signed in

- **WHEN** the server account is signed in to Codex and a user creates a Codex bot
- **THEN** the bot is Not signed in, and Terminay has not read the server account's `~/.codex`

### Requirement: Sign-in shows only the chosen way

The Sign-in setting SHALL be one card. Its choice SHALL list every way the agent declares, each saying whether it is ready on this bot: a token Saved or Not set, a device sign-in Signed in or Not signed in. Under the choice, the card SHALL show only the controls of the way that is chosen: for a device sign-in, its state, Sign in (Sign in again when it is the bot's sign-in), and Sign out only while it is the bot's sign-in; for a token, its state and either its value field with Save, while no value is saved or one is being replaced, or Replace and Delete once a value is saved, with its copy menu beside Save or Replace; for Custom Provider, the controls Custom Provider sign-in describes. The controls of the ways not chosen SHALL NOT be shown. While the bot is not signed in and no way is chosen, the card SHALL show only the choice.

Choosing a token or a Custom Provider that is saved for this bot SHALL make it the bot's sign-in at once. Choosing any other way SHALL show its controls without changing the bot's sign-in: a token SHALL become the bot's sign-in when its value is saved or copied there, and a device sign-in when it completes. While the way shown is not the bot's sign-in, the card SHALL name the way the bot still signs in with.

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

### Requirement: Tokens are kept in the vault and injected without arguments

A token SHALL be entered in a bot's Agent tab, and SHALL be kept in the server vault for that bot. Terminay SHALL pass a token only into the environment of the agent processes it starts for that bot. The server SHALL supply the value in the execution environment through the pinned local engine’s socket API; it SHALL NOT interpolate the value into a command or process argument.

Terminay SHALL NEVER put the value in process arguments, the container's configuration, the image, the volume, logs, diagnostics, or errors. It SHALL launch each agent with the declared bot config files and launch environment that keep the agent itself from writing the token to the bot's home or passing it to tool shells. The image SHALL provide `terminay-tool-shell`, which runs a command without the variables named in `TERMINAY_CREDENTIAL_VARIABLES`, and Terminay SHALL set that variable, for each agent it starts, to the names of the agent's declared credential variables and of the Custom Provider's key variable, never their values. Copying a token to another bot SHALL be an explicit user action.

The agent and anything it runs act as the same user, so they can read the token from the agent's own process. The Agent tab and Settings SHALL say so where a token is entered.

#### Scenario: Claude Code with a sign-in token

- **WHEN** a Claude Code bot whose Sign-in is a sign-in token starts a session
- **THEN** the agent is signed in, and neither the host's process listing nor inspection of the container or the exec shows the token

#### Scenario: API key

- **WHEN** a user sets a Claude Code bot's Sign-in to API key and enters a key
- **THEN** its sessions use that key, and no other bot can use it
