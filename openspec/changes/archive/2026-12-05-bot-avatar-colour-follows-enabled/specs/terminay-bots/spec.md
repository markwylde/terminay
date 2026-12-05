## RENAMED Requirements

- FROM: `### Requirement: Stopped bots have greyscale avatars`
- TO: `### Requirement: Disabled bots have greyscale avatars`

## MODIFIED Requirements

### Requirement: Disabled bots have greyscale avatars

While a bot is disabled, every surface showing its avatar with its activity dot SHALL draw the avatar in greyscale, whatever the bot's activity or machine state: a Critter or picture desaturated, a Character tile in the grey of its colour's luminance. While the bot is enabled, the avatar SHALL be in colour whatever its activity, including while its machine is stopped. A bot profile that does not say whether the bot is enabled SHALL read as enabled. The activity dot SHALL keep its colour. Avatars without an activity dot SHALL be in colour, even for a disabled bot. Where such an avatar's status is also given in words, as in Home's sidebar roster tooltip and the Home Bots widget, a disabled bot's status SHALL read "Stopped, turned off".

#### Scenario: Idle bot in the sidebar roster

- **WHEN** an enabled bot with a Critter avatar has no live, queued, or waiting session and its environment is running
- **THEN** its avatar in Home's sidebar roster is in colour and its activity dot is green

#### Scenario: Enabled bot starts working

- **WHEN** an enabled bot with a Critter avatar starts a session
- **THEN** its avatar stays in colour and its activity dot turns amber

#### Scenario: Enabled bot with its machine off

- **WHEN** an enabled bot with a Character avatar on colour `#7cc4f5` has a stopped environment and no sessions
- **THEN** its tile stays `#7cc4f5` and its activity dot is grey

#### Scenario: Disabled bot

- **WHEN** a bot with a Character avatar on colour `#7cc4f5` is disabled while its environment is still running
- **THEN** its tile is a neutral grey and its activity dot keeps the colour of its activity

#### Scenario: Disabled bot finishing a session

- **WHEN** a disabled bot with a Critter avatar still has a running session
- **THEN** its avatar is greyscale and its activity dot is amber

#### Scenario: Picture avatars

- **WHEN** a bot with a picture avatar has a stopped environment
- **THEN** the picture is in colour while the bot is enabled and desaturated while it is disabled

#### Scenario: Disabled bot's status in words

- **WHEN** a disabled bot whose environment is running is shown in Home's sidebar roster and Home's Bots widget
- **THEN** the roster's tooltip and the widget's detail say "Stopped, turned off", not "Idle"

#### Scenario: Disabled bot in a chat message

- **WHEN** a disabled bot's avatar is shown beside one of its chat messages, without an activity dot
- **THEN** the avatar is in colour

### Requirement: Critter avatars animate activity

While the device's **Animate bot avatars** setting is on, a Critter avatar shown with its activity dot SHALL animate as Chara's `sleeping` state while the bot is disabled or its machine is stopped, and otherwise as `working` while the bot is working, `thinking` while queued, and `idle` while idle or needing you. While the setting is off, or the system asks to reduce motion, it SHALL be still. Avatars without an activity dot SHALL be still. **Animate bot avatars** SHALL be an Accessibility setting, on by default, chosen per device.

#### Scenario: Working bot animates

- **WHEN** an enabled bot with a Critter avatar is working
- **THEN** its avatar in Home's sidebar roster animates as Chara's `working` state, in colour

#### Scenario: Enabled bot with its machine off sleeps in colour

- **WHEN** an enabled bot with a Critter avatar has a stopped environment and no sessions
- **THEN** its avatar is in Chara's `sleeping` state, in colour

#### Scenario: Idle bot with its machine on

- **WHEN** an enabled bot with a Critter avatar has a running environment and no sessions
- **THEN** its avatar is in Chara's `idle` state, in colour

#### Scenario: Disabled bot sleeps in grey

- **WHEN** a bot with a Critter avatar is disabled, whatever its activity
- **THEN** its avatar is in Chara's `sleeping` state, in greyscale

#### Scenario: Animation turned off

- **WHEN** the user turns Accessibility › Animate bot avatars off on this device
- **THEN** every Critter avatar is still, and a disabled bot's avatar is still greyscale
