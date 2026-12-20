## MODIFIED Requirements

### Requirement: Documentation follows desktop zoom

The Documentation editor SHALL follow the desktop zoom level that Zoom in, Zoom out, and Reset zoom set for terminals. Each zoom step SHALL scale rich text, source mode, and diff mode text by the same proportion it scales a default-sized terminal. The document SHALL fill its pane at every zoom level. A Documentation tab opened after the zoom level changed SHALL start at the current level. Editor toolbars SHALL keep their size.

#### Scenario: Zooming in on a document

- **WHEN** a Documentation tab is open and the user invokes Zoom in
- **THEN** the document text grows

#### Scenario: A document in a wide pane

- **WHEN** a document is open in a pane 1600 pixels wide, at the default zoom or zoomed in
- **THEN** its text area is as wide as the pane

#### Scenario: Resetting zoom

- **WHEN** the user invokes Reset zoom after zooming a document
- **THEN** the document text returns to its default size

#### Scenario: Opening a document while zoomed

- **WHEN** the user opens a document after zooming out
- **THEN** the document opens at the zoomed-out size

### Requirement: Project images and assets

Relative project images and assets SHALL resolve from the document folder through server-authorized resource identities. Image insertion that creates or copies a project file SHALL be an explicit filesystem mutation with normal project scope validation. Rich-editor images SHALL preserve their intrinsic aspect ratio and SHALL shrink to fit the Documentation canvas when they are wider than it.

#### Scenario: Rendering a relative image
- **WHEN** a document references a relative project image
- **THEN** it resolves from the document folder through a server-authorized resource identity, preserving aspect ratio and shrunk to fit the canvas

#### Scenario: A small image
- **WHEN** a document shows an image narrower than the canvas
- **THEN** the image keeps its own size

#### Scenario: Inserting an image file
- **WHEN** image insertion creates or copies a project file
- **THEN** it is an explicit filesystem mutation subject to normal project scope validation
