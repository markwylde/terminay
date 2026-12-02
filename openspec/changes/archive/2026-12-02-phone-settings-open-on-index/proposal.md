## Why

On a phone, opening Settings lands on its first category (Files) instead of the list of categories, and a bot's Configure lands on Profile instead of its list of places (issue #722). The user has to press Back before they can choose where to go, and the page they land on was never asked for. Wide windows show the list beside the first place, so the phone is the only layout where the first place hides the choice.

## What Changes

- Below 600px, Settings opened without a named category or item shows its list of categories first. Choosing one opens it, as it does now.
- Settings opened at a named category or item (a deep link, such as Open settings for a macro) still opens on that category or item at every width, and a later request to show a category while Settings is open moves to it.
- Below 600px, choosing Configure from a bot's menu shows the list of Configure's places first. Opening a named place from Chat (for example a trigger's Configure link) still opens that place.
- Because the phone now lands on the category list, search results typed there show under the search field in place of the categories, and a page that stands alone (connecting, server unavailable) shows instead of an empty list.
- Wide layouts are unchanged: the first place still shows beside its sidebar or tabs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: "Settings is a sidebar page" opens on the category list below 600px unless a category or item was asked for, and shows search results in place of that list.
- `terminay-bots`: "Configure's places on a narrow bot tab" opens on the list of places when Configure is chosen from Chat.

## Impact

- `src/shared/SharedSettingsRouteBody.tsx`: the narrow stage can be held by its caller; the phone index shows search results and gives way to stand-alone pages.
- `src/components/SettingsWindow.tsx`: holds the narrow stage across category pages, starting on the list unless a category or item was asked for.
- `src/workspace/bots/BotTab.tsx`: entering Configure from Chat shows the index on a narrow tab; a session focus request opens Sessions.
- E2E: `e2e/settings.spec.ts`, `e2e/bots.spec.ts`. Renderer only; no host, server or protocol change.
