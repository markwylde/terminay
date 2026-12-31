## ADDED Requirements

### Requirement: Shortcut recording can be cancelled
In Settings › This device › Shortcuts, a recording row SHALL be highlighted and show a quiet Cancel button in place of Record. During capture it SHALL show instructions in place of the usual detail and hide the binding and More. The row SHALL fill its pane with sizing and instructions based on the primary pointer. Cancel and Escape SHALL end capture, preserve the binding, and focus Record. A valid shortcut SHALL set the binding and end capture.

#### Scenario: Instructions follow the primary pointer
- **WHEN** a person starts recording a shortcut
- **THEN** the detail reads “Press keys on a connected keyboard.” when the primary pointer is touch and “Press a key combination, or Esc to cancel.” otherwise, at any pane width

#### Scenario: Cancel by touch
- **WHEN** a person taps Record and then Cancel on a touch device
- **THEN** the row shows its usual detail, original binding and actions, Record has focus, and normal keyboard input resumes

#### Scenario: Cancel with a mouse
- **WHEN** a person clicks Record and then Cancel
- **THEN** the row shows its usual detail, original binding and actions, Record has focus, and normal keyboard input resumes

#### Scenario: Cancel with Escape
- **WHEN** a person starts recording and presses Escape
- **THEN** the row shows its usual detail, original binding and actions, Record has focus, and normal keyboard input resumes

#### Scenario: Record a replacement
- **WHEN** a person presses a valid shortcut during capture
- **THEN** the row shows the replacement binding with its usual detail and actions, and normal keyboard input resumes
