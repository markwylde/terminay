## Context

Desktop menu commands and named browser menu commands reach the shared workspace view's dispatcher. Its project-scoped fallback requires a mounted project workspace. The view already listens for shortcuts on Home and on the start chooser, which takes the place of a project workspace until a choice is made.

## Decisions

- Handle the command ID `new-project` before the view dispatcher's project-workspace fallback. Call the creation callback used by the project bar and Home's New project action and return its result. The callback uses the selected server, manages pending creation and activation, and waits for the server's project state.
- Accept `new-project` in the view's existing shortcut listener when Home or a start chooser is in front. The listener matches the current binding, including a rebind, and consumes repeat events without dispatching them. A fully mounted project already handles its renderer shortcut through the same creation callback. Desktop's input handler consumes a matching accelerator before the renderer receives a keydown and sends a `menu.command` host event to the shared dispatcher.
- Keep browser menu binding and display changes in #1534. Both the existing default-key browser menu route and the named `new-project` event from #1534 reach creation in the shared view. Shortcut matching in the shared renderer uses the current configured binding. Issue #1534 owns menu behavior when that binding changes.

## Risks and verification

The view and project workspace both listen for keyboard input. Keep the existing ownership check between them and assert a single additional project tab for each invocation. Check the visible, enabled native menu item and a rebound Desktop accelerator in Electron. Exercise the browser menu and shortcut with and without project tabs on Home, and while a start chooser is in front. Send a repeated browser keydown after creation to check that the next chooser stays in front. An awaiting project keeps its own chooser after the new one comes forward.

Project creation still goes through the renderer's authorized workspace client. Home remains device-local presentation, and the server continues to own project creation and start state.
