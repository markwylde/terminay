## ADDED Requirements

### Requirement: Settings is a sidebar page
Settings SHALL be a sidebar page built from the shared parts. From 600px wide its categories SHALL be listed in a sidebar beside the open category. Below 600px it SHALL show the category list alone, and choosing a category SHALL show that category alone with a Back link to the list. Search SHALL sit above the categories and its results SHALL replace the open category.

#### Scenario: A wide window
- **WHEN** Settings is 1280px wide
- **THEN** the categories are in a sidebar and the open category is beside them

#### Scenario: A phone
- **WHEN** Settings is 390px wide and the user chooses "AI"
- **THEN** only the AI settings show, under a header with a Back link to the categories

### Requirement: Settings controls and save status
An on/off setting SHALL be a switch, a setting with fixed options SHALL be the shared choice, and text and number settings SHALL be shared fields. The page header SHALL show whether changes are saved and SHALL hold "Reset to defaults…". A change that fails to save SHALL show a banner naming the setting and the value it went back to.

#### Scenario: Choosing an option
- **WHEN** the user opens "Set title with AI" and picks a provider
- **THEN** the choice closes, shows the provider, and the header says "Saved" once it is stored

#### Scenario: A failed save
- **WHEN** storing a changed setting fails
- **THEN** a banner names the setting and says it went back to its saved value
