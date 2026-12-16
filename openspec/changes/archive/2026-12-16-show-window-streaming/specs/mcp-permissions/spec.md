## ADDED Requirements

### Requirement: Carrying a window's content in parts never asks

The internal operation `stage_window_content`, which carries part of a large window document or data from a terminal's MCP adapter to the server, SHALL belong to App Windows. It SHALL never ask: Never Allow on App Windows SHALL refuse it, and Ask Permission and Always Allow SHALL let it through without an approval prompt. The `show_window` call that uses the parts SHALL be evaluated under App Windows as any other, so a user who asks about windows is asked once per window, however many parts its content took.

#### Scenario: A large window under Ask Permission

- **WHEN** App Windows is Ask Permission and an agent shows a window whose document travels in five parts
- **THEN** no prompt appears for the parts, and one approval prompt appears for the window

#### Scenario: Windows never allowed

- **WHEN** App Windows is Never Allow and an agent's adapter sends part of a window's document
- **THEN** the part is refused with `permission_denied` and nothing is kept
