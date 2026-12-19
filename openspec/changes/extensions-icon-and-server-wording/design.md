## Context

`getCategoryIcon` draws a Settings category's icon by id and falls back to a bare circle for an id it does not know. It has no case for `extensions`.

Every server reports its extensions with `authorityLabel`, which is "This server" on both the embedded and the standalone server. `ExtensionSettingsSection` keeps that label and passes it to `ExtensionManager`, where it is always put after "on" or "to".

## Goals / Non-Goals

**Goals:**
- Extensions has an icon, and a category without one cannot ship unnoticed.
- No Extensions wording has "This server" in the middle of a sentence.

**Non-Goals:**
- Changing `authorityLabel`. It is a label, and is right where it stands alone.
- "This server" as a heading, a list item or the start of a sentence elsewhere in the app.
- Naming the server by its own name on this page ("Local"). The issue asks for the wording it has, in lower case, and the line above the page already names the place ("On Local · every device connected to it").
- The name shown before a server has reported its label, or when it cannot. That is the name Settings gives the place.
- An extension card's own "this server" wording, which is fixed text and already lower case.

## Decisions

1. **Lower-case the generic label where it is read, in the client.** A small function, `serverInSentence`, returns "this server" for exactly "This server" and any other label unchanged. `ExtensionManager` applies it once to the name it is given, since every use there is inside a sentence, and `ExtensionSettingsSection` applies it to its "Working on" message. *Alternatives:* sending "this server" from the server would need every server upgraded and would be wrong wherever the label stands alone; lower-casing the first letter of any label would damage names such as "Build Box". Both bundled servers report "This server" today; the label is free text in the protocol, so other values are kept.

2. **A puzzle piece for Extensions.** It is the usual mark for extensions and no other category uses it. It is drawn in the same 24-unit box with the same stroke as the rest. *Alternative:* the `lucide-react` `Puzzle` component would be the only icon in the file drawn another way.

3. **Keep the fallback circle and test against it.** The fallback keeps the sidebar aligned for an id the client does not know. The test draws every category the app declares: `terminalSettingsCategories`, the categories in `settingsPlaces.ts` that are not settings fields, and `SETTINGS_CATEGORY_GROUPS`. It fails if one matches the fallback or another category. The groups alone are not enough, because a category no group names is still listed, under System. *Alternative:* typing the id as a union for an exhaustive `switch` would not catch two categories with one icon, and the id reaches the function as a plain string.

No security or architectural boundary is crossed: this is renderer-only presentation.

## Risks / Trade-offs

- [A server whose owner names it exactly "This server" is lower-cased too] → it reads correctly either way.
