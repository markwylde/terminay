## ADDED Requirements

### Requirement: The profile menu grows out of its chevron

The chevron beside **New terminal tab** in a project's panel tab strip SHALL open a menu of the available shell profiles, drawn by the design system's popup and anchored to that chevron. **New terminal with profile…** from a tab's context menu, a right-click on **New terminal tab**, or the Command Bar SHALL open the same menu from the chevron of that tab's group or of the active group. Choosing a profile SHALL open one terminal with it in that group and change no default. The menu SHALL stay dark with the workspace.

#### Scenario: Pressing the chevron

- **WHEN** the user presses the chevron in a window at least 600px wide
- **THEN** a menu of profiles opens joined to the chevron, with no dialog or dimmed backdrop over the workspace
- **AND** the menu follows the chevron if the chevron moves while the menu is open

#### Scenario: Choosing a profile from the menu

- **WHEN** the user chooses a profile from the menu
- **THEN** the menu closes and one terminal opens with that profile in the chevron's group, and no default changes

#### Scenario: Opening from the Command Bar

- **WHEN** the user runs **New terminal with profile…** from the Command Bar or a tab's context menu
- **THEN** the same menu opens joined to the chevron of the active group or of that tab's group

#### Scenario: Dismissing the menu

- **WHEN** the user presses Escape in the menu
- **THEN** it closes and focus returns to the chevron, or to the active terminal when it was opened from the Command Bar

#### Scenario: A narrow window

- **WHEN** the user runs **New terminal with profile…** in a window under 600px wide, which shows no tab strip
- **THEN** the menu opens as a titled sheet at the bottom with Close

#### Scenario: No chevron to grow from

- **WHEN** the user runs **New terminal with profile…** in a window 600px or wider whose tab strip is hidden by compact chrome, or in a project with no panel group
- **THEN** the menu opens at the top of the workspace, joined to nothing

#### Scenario: Many profiles

- **WHEN** more than seven profiles are available
- **THEN** the menu starts with a search field and its profiles are under the headings System default, Discovered on this server and Custom profiles

### Requirement: Profile sources are worded for people

The profile menu and the Shell settings page SHALL say where a profile came from in plain words, and never show an internal source id such as `system`, `account` or `etc-shells`. A source the words do not cover, and a source the section already names, SHALL be left out. No row's detail SHALL repeat its title.

#### Scenario: The menu's rows

- **WHEN** the profile menu lists System default, the account's shell and a shell listed in `/etc/shells`
- **THEN** System default has no detail line, the account's shell reads "Your account's shell", the other reads "Found in /etc/shells", and no row shows `system`, `account` or `etc-shells`

#### Scenario: Other sources

- **WHEN** a profile was found through the SHELL variable, a standard install location, Windows Subsystem for Linux, or earlier shell settings
- **THEN** it reads "From your SHELL setting", "Found in a standard location", "Windows Subsystem for Linux" or "From your earlier shell settings"

#### Scenario: The Shell settings rows

- **WHEN** the user opens Settings › Shell for a server
- **THEN** each profile row's facts word its source as the menu does, with availability and default status, and no row shows `system`, `account` or `etc-shells`

## MODIFIED Requirements

### Requirement: Profile manager and editor

The profile manager SHALL list System default, discovered profiles, and custom
profiles with availability, where a discovered profile came from in plain words,
and default or project-use status. Users
SHALL be able to create, copy, rename, reorder, edit, validate, and delete
custom profiles. The editor SHALL expose target, startup mode, ordered
arguments, environment variables, icon, and colour without requiring JSON or a
quoted command line. Advanced fields SHALL be visually separated and SHALL
explain that profiles can execute programs on the connected server.

#### Scenario: Editing without JSON

- **WHEN** the user edits a custom profile
- **THEN** target, startup mode, ordered arguments, environment variables, icon,
  and colour are editable through fields, with no JSON or quoted command line
  required

#### Scenario: Advanced fields carry a warning

- **WHEN** advanced profile fields are shown
- **THEN** they are visually separated and explain that profiles can execute
  programs on the connected server
