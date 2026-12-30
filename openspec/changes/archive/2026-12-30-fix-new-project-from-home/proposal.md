## Why

The New project menu entry and shortcut can leave a user stranded on Home or on an unfinished project's start chooser. The command currently relies on a project workspace to handle it, and those views have no active project workspace.

## What Changes

- Make New project work from the application menu and configured shortcut on Home and while a project awaits a start choice.
- Use the existing project creation flow so the new project opens its own start chooser. A previously awaiting project keeps its own chooser.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-start-chooser` gains scenarios for starting a project from Home or from another project's chooser.

## Impact

The shared workspace renderer handles the command for Desktop and browser clients. Docker end-to-end tests exercise the real menus and shortcut. Issue #1534 separately covers browser menu bindings.
