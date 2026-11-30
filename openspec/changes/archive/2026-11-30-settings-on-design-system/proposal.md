## Why

Settings is the screen with the most controls and it breaks the written UI rules most often: its text starts on several different left edges, its selects are the browser's, its switches and buttons are its own, and on a phone the category list and a category's page fight for one column. The shared parts were also dark only, while the rest of Terminay follows the system's light or dark setting.

## What Changes

- Settings is a sidebar page built from the design system: categories in a sidebar from 600px, and below that a list of categories that opens one category with a Back link.
- Ordinary settings use the shared parts: a switch row for on/off, the shared choice for one of several, the shared field for text and numbers, shared sections and buttons. Number settings with a range keep their slider.
- Settings are grouped in cards: each group's name sits above one ground that holds all its settings, with the control at the end of each row from 600px, and a band that reaches both edges on a phone. Categories keep their icons in the sidebar.
- Save status and "Reset to defaults…" move to the page header. A failed save shows a banner that names the setting and the value it went back to.
- Deleting the stored OpenAI key asks first through the shared confirmation.
- The shared parts take light colours when the system is light and dark colours when it is dark.
- Categories with their own bodies (import and export, workflows, macros, shell profiles, servers, updates, extensions) sit inside the new page and keep their own controls for now.

## Capabilities

### New Capabilities

### Modified Capabilities
- `design-system`: shared parts follow the system's light or dark setting.
- `settings-shortcuts-and-desktop-integration`: Settings is laid out as a sidebar page from shared parts.

## Impact

- `src/shared/SharedSettingsRouteBody.tsx`, `src/components/SettingsWindow.tsx`, `src/settings.css`; `packages/design-system` (light palette, sidebar page count and stand-in pane, search hint, range on number fields).
- `e2e/support/settings.ts` and about 30 specs that drive Settings now use roles and names instead of native selects and checkboxes.
- `scripts/ui-adherence/counts.json`: native selects, raw colours and raw layers fall.
- Visible: labels are sentence case, shortcut "Listen" is "Record", and a shortcut's Clear and Reset are in its More menu.
