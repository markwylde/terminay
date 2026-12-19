## MODIFIED Requirements

### Requirement: Every Settings category is built from shared parts in cards
Every Settings category SHALL be built from the shared parts. Each group of settings SHALL have its name above a card that holds its rows, and no label, help, description or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and states SHALL use the shared status marks. A collection SHALL show one level at a time, as its own requirement states.

#### Scenario: Shell profiles
- **WHEN** the user opens Shell on a server
- **THEN** the defaults, the search and each group of profiles are in cards, and "Default shell profile" is a shared choice

#### Scenario: Nothing to list
- **WHEN** no MCP servers are connected
- **THEN** "No servers are connected." is shown inside the "Connected MCP servers" card

## ADDED Requirements

### Requirement: Settings collections open one level at a time
A Settings collection (Servers, Macros, Workflows, Extensions) SHALL show one level at a time at every width: entering it SHALL show its list, filling the section beside the sidebar. Opening an item SHALL replace the list, titled in the page header with a back link naming the category, which SHALL return to the list. Deleting or forgetting the open item SHALL show the list. A link, command or search result naming an item SHALL open it.

#### Scenario: A wide window shows the list alone
- **WHEN** the user opens Settings › Local › Macros in a 1280px window
- **THEN** the macro list fills the section beside the Settings sidebar and no macro is shown beside it

#### Scenario: Opening an item replaces the list
- **WHEN** the user presses "Update OS" in the macro list
- **THEN** the section shows that macro, the page header is titled "Update OS" with a back link "Macros", and the macro list is not shown

#### Scenario: Back returns to the list
- **WHEN** the user presses the back link "Macros" from an open macro
- **THEN** the macro list is shown again

#### Scenario: Opened at an item
- **WHEN** Settings is opened at the macro "Say hello to person"
- **THEN** that macro is shown, with a back link "Macros"

#### Scenario: Deleting the open item
- **WHEN** the user deletes the open macro
- **THEN** the macro list is shown again

#### Scenario: A phone
- **WHEN** the user opens Macros in a 390px window and presses a macro
- **THEN** the macro replaces the list, with a back link "Macros"

### Requirement: A Settings collection's actions are in the page header
While a Settings collection's list is shown, its add action (Add server…, New macro, New workflow, Install extension…) SHALL be in the page header and SHALL open what it adds in place of the list. While an item is shown, its own controls, such as Save and Discard, SHALL be in the page header.

#### Scenario: The add action
- **WHEN** the user opens Settings › Local › Macros
- **THEN** New macro is in the page header and not in the list

#### Scenario: An item's controls
- **WHEN** the user opens a macro
- **THEN** Save and Discard are in the page header

#### Scenario: Installing an extension
- **WHEN** the user presses Install extension… in the page header of Extensions
- **THEN** the install page opens in place of the list, with a back link "Extensions"

### Requirement: A Settings collection's list keeps unsaved changes and errors in view
A collection saved with its own Save (Macros, Workflows) SHALL show its unsaved state, Save and Discard in the page header while its list is shown and it has unsaved changes. A load or save error SHALL show under the page header at either level.

#### Scenario: Unsaved changes made from the list
- **WHEN** the user creates a macro and goes back to the list without saving
- **THEN** the page header says there are unsaved changes and offers Save and Discard while the list is shown

### Requirement: An empty Settings collection shows one empty state
A Settings collection with nothing to list SHALL show one empty state as the whole section, in a card, with no list and no item beside it, and it SHALL say how to add one with the add action in the page header. A collection that is still loading, or that holds an empty category, SHALL NOT show it, and a filter that matches nothing SHALL NOT show it.

#### Scenario: No saved servers
- **WHEN** the user opens Settings › This device › Servers with no saved servers
- **THEN** the section shows one empty state saying there are no saved servers, with no list column and no detail, and Add server… is in the page header

#### Scenario: Adding from an empty collection
- **WHEN** a server has no workflows and the user presses New workflow in the page header
- **THEN** the new workflow opens in place of the empty state, with a back link "Workflows"
