## MODIFIED Requirements

### Requirement: Settings is a sidebar page
Settings SHALL be a sidebar page built from the shared parts. From 600px wide its categories SHALL be listed in a sidebar beside the open category. Below 600px it SHALL open on the category list alone unless it was asked for a category or item, and choosing a category SHALL show that category alone with a Back link to the list. Search SHALL sit above the categories and its results SHALL replace the open category, or the category list below 600px.

#### Scenario: A wide window
- **WHEN** Settings is 1280px wide
- **THEN** the categories are in a sidebar and the open category is beside them

#### Scenario: A phone
- **WHEN** Settings is 390px wide and the user chooses "AI"
- **THEN** only the AI settings show, under a header with a Back link to the categories

#### Scenario: Opening Settings on a phone
- **WHEN** a user opens Settings in a 390px window without naming a category
- **THEN** the category list shows, with no category open

#### Scenario: Opening Settings at an item on a phone
- **WHEN** Settings is opened in a 390px window at the macro "Update OS"
- **THEN** the macro "Update OS" shows, under a header with a Back link to Macros

#### Scenario: Opening Settings at a collection on a phone
- **WHEN** Settings is opened in a 390px window at Macros, naming no macro
- **THEN** the list of macros shows, under a Back link to the categories

#### Scenario: From the list to a collection on a phone
- **WHEN** a user on the 390px category list chooses Macros
- **THEN** the list of macros shows, under a Back link to the categories

#### Scenario: Searching from the list on a phone
- **WHEN** a user on the 390px category list types "apt-get upgrade" into search
- **THEN** the results show under the search field in place of the categories, and the field keeps focus

#### Scenario: A server that cannot be shown on a phone
- **WHEN** Settings opens in a 390px window on a server that is still connecting
- **THEN** the page saying it is connecting shows, not an empty category list
