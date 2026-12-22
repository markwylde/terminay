## MODIFIED Requirements

### Requirement: File and folder panels

Files and folders opened from project navigation SHALL become dockable panels in the relevant project. Pull requests and issues open as panels too. Closing any of these panels, from its tab or the compact switcher, SHALL close only that panel and dispose only its resources, whatever panels other projects and folders of the window hold; terminal termination SHALL be explicit terminal lifecycle behaviour.

#### Scenario: Closing a file panel
- **WHEN** a file or folder panel is closed
- **THEN** only that panel's resources are disposed

#### Scenario: Closing a file tab with file tabs open elsewhere
- **WHEN** a user closes a file tab with its close button while another project or folder holds a file tab with unsaved edits
- **THEN** only the pressed tab closes, and the other tab and its unsaved edits remain

#### Scenario: Closing a file from the compact switcher
- **WHEN** a user closes a file from the compact switcher while another project or folder holds a file tab
- **THEN** only the chosen panel closes

#### Scenario: Folders of one project
- **WHEN** a user closes a file or folder panel while another folder of the same project holds one
- **THEN** only the chosen panel closes

#### Scenario: Pull request and issue panels
- **WHEN** a user closes a pull request or issue panel while another project or folder holds one
- **THEN** only the chosen panel closes
