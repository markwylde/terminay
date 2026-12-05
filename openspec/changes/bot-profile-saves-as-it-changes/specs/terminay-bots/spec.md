## MODIFIED Requirements

### Requirement: Profile and Agent tabs divide a bot's settings

A bot's settings SHALL be divided between two Configure tabs:

- **Profile**: who the bot is and how it behaves. It SHALL hold an Identity card (name, avatar, description, instructions), a Behaviour card (Investigate failures, Remember rules), and Delete. It SHALL have no Save button.
- **Agent**: how the bot's agent runs. It SHALL hold an Agent card (agent, model, approval mode), the Sign-in card (see bot-environment), and an Access card (Terminay MCP access, Inspect other bots).

No setting SHALL appear on both tabs. In the list of Configure's places, Agent SHALL name the bot's agent and model.

#### Scenario: Agent settings are not on Profile

- **WHEN** a user opens a bot's Profile
- **THEN** it shows Identity, Behaviour and Delete, and no Save button and no agent, model, approval mode, sign-in, Terminay MCP access or Inspect other bots setting

#### Scenario: Agent tab holds the agent's settings

- **WHEN** a user opens a bot's Agent tab
- **THEN** it shows the Agent, Sign-in and Access cards, in that order

#### Scenario: Changing the model

- **WHEN** a user chooses another model on the Agent tab
- **THEN** the bot's model is saved without a separate Save, and the next session uses it

#### Scenario: An agent save is refused

- **WHEN** the server refuses a change of approval mode on the Agent tab
- **THEN** the approval mode shows its saved value again, with a message at it that says it did not change and why

#### Scenario: Profile and Agent changes together

- **WHEN** a user changes a bot's approval mode on the Agent tab, and then edits its name on Profile
- **THEN** the Agent tab's save sends only the approval mode, Profile's save sends the name and no other Profile or Agent setting, and the bot has both the new approval mode and the new name

## ADDED Requirements

### Requirement: A bot's settings save as they change

Every setting on a bot's Profile and Agent tabs SHALL save as it changes. A switch or choice SHALL save as soon as it is changed. Name, Character and Description SHALL save when their field is left, or a second after the last key. Instructions, a prompt, SHALL save when its field is left. Leaving Profile SHALL save any text still waiting to be saved. Profile SHALL say that its settings apply to sessions that start after they are saved.

#### Scenario: Switching a behaviour

- **WHEN** a user switches Remember rules off on Profile
- **THEN** Remember rules is saved off at once, without a separate Save

#### Scenario: Editing the name

- **WHEN** a user types a new name on Profile and leaves the field, or stops typing for a second
- **THEN** the new name is saved without a separate Save

#### Scenario: Editing instructions

- **WHEN** a user types in Instructions on Profile
- **THEN** nothing is saved until the field is left, and then the instructions are saved

#### Scenario: Leaving Profile straight after typing

- **WHEN** a user types a description and opens another Configure tab within a second
- **THEN** the description is saved

### Requirement: Each bot setting saves on its own

Each save of a bot setting SHALL send only that setting, with the bot's saved name and agent, which identify it, so a save on one tab never undoes a save on the other. A bot's saves SHALL reach the server one at a time.

#### Scenario: Switching a behaviour sends only that behaviour

- **WHEN** a user switches Remember rules off on Profile
- **THEN** the save sends Remember rules, the bot's saved name and agent, and no other setting

### Requirement: A bot setting that fails to save keeps the user's work

When a save of a bot setting fails, a switch or choice SHALL show its saved value again, with a message at that setting that starts with its saved value and says why it did not change, until a later save of that setting works. Typed text SHALL stay in its field, marked not saved with the reason, and with Try again.

#### Scenario: A profile switch is refused

- **WHEN** the server refuses switching Investigate failures off on Profile
- **THEN** the switch shows on again, with a message at it that says it is still on and why

#### Scenario: A profile choice is refused

- **WHEN** the server refuses a new avatar colour on Profile
- **THEN** the colour shows its saved value again, with a message at it that names that colour and says why

#### Scenario: Typed text is refused

- **WHEN** the server refuses a new description typed on Profile
- **THEN** the typed description stays in its field, marked not saved with the reason, and Try again saves it

#### Scenario: A name another bot has

- **WHEN** a user types the name of another bot on Profile
- **THEN** the name stays in its field, marked not saved with the server's reason, and nothing else on Profile changes

### Requirement: A wrong bot setting saves nothing

A wrong value SHALL save nothing and SHALL say why at its field. Wrong values are an empty name, a name over 40 characters, a character avatar of more than one character or emoji, a description over 200 characters, and instructions over 32 KiB.

#### Scenario: An empty name

- **WHEN** a user clears the bot's name on Profile
- **THEN** nothing is saved, and the Name field says the bot needs a name

#### Scenario: A description that is too long

- **WHEN** a user's description is over 200 characters
- **THEN** nothing is saved, and the Description field says how long a description can be
