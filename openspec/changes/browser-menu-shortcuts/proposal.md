## Why

After someone changes a shortcut, the browser menu can still show the old
keys, do nothing, or run the command now assigned to those keys. A menu
selection must keep its meaning when a shortcut changes.

## What Changes

- Send New terminal tab, New project, Set project root to working directory
  and Toggle file explorer sidebar through the shared application command
  dispatcher by name.
- Show each shared application command row's current shortcut in the browser
  menu and expose the same keys to assistive technology. Omit the hint when
  the command is unbound.

## Capabilities

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration` defines how in-page command
  hints follow configured bindings.

## Impact

The browser menubar and its compact sheet consume existing shortcut settings
and the existing command event. Browser regression tests cover the menu
through Settings and the workspace. Issue #1533 covers New project dispatch
from Home and the start chooser.
