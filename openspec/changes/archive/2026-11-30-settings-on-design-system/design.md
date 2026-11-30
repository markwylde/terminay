## Context

ADR 0156 puts shared UI in `packages/design-system` and measures it against the 62 rules. PR #707 wrapped the workspace window in the design root. Settings is the first whole screen rebuilt from the parts.

## Goals / Non-Goals

**Goals:** one left edge, shared controls for every ordinary setting, one column at a time on a phone, the same behaviour as before, light and dark.

**Non-Goals:** changing what is saved or when; Undo after a change (rules 33 and 34, a later change); converting the categories that have their own bodies; changing the server rail's tiles, which `settings-server-rail` requires.

## Decisions

- **`SidebarPage` owns the shell.** The category list is its sidebar; search results are shown through its stand-in pane so they replace whatever category was open. The alternative, a custom two-pane layout, is what the screen had and what the rules replace.
- **The palette follows `prefers-color-scheme`,** like `src/index.css`. Only colour tokens differ; sizes, spacing and layers do not. A browser test holds every text token to 4.5:1 on every ground in both palettes. A per-user theme switch was not added because the app has none.
- **The server rail stays as tiles** beside the page when wide and as a row above the categories when narrow.
- **E2E drives controls by role and name** through `e2e/support/settings.ts`, so a later change of markup does not break specs again.

## Risks / Trade-offs

- Specs that close Settings straight after a change could race the save; they now wait for "Saved".
- Categories with their own bodies look different from converted ones until they are converted.
