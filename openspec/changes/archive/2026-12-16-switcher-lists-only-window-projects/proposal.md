## Why

On a phone the switcher shows a project called "Automations" that cannot be used (issue #701). Its close control does nothing, and pressing its terminal does not open it. Nothing says why.

It is not a project and it is not out of date. It is the server's automation space, which still holds a kept run terminal. Two things go wrong in the client:

- The switcher is built from the same sources as the Tabs section. Those include terminals this window does not show (ADR-0071), so the automation space, and on a narrow Desktop window projects of other workspace windows, appear on the rail as if they were this window's projects. Close, edit, new terminal and folder actions then find no such project and silently stop.
- Activating an automation terminal opens its Home tab but does not bring Home to the front. From the Tabs section Home is already in front, so this only shows when the terminal is activated while a project is.

## What Changes

- The compact switcher lists the projects this window presents and nothing else: never the automation space, never a project of another workspace window. Those terminals stay in the Tabs section, and automation terminals in the Automations section, where each can be opened and closed.
- Activating an automation terminal brings Home to the front with that terminal's tab, wherever it is activated from.
- Activating an agent that runs in such a terminal goes where activating the terminal goes, instead of doing nothing. So does activating a Home overview row, such as a workflow's, for one.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs`: the compact switcher lists only the projects the window presents.
- `automations`: the automation space is listed in Tabs, as ADR-0071 decided and Tabs already does; it stays out of the switcher.
- `workspace-dashboard`: activating a terminal outside the window's projects always shows it, and so does activating its agent.

## Impact

- `src/workspace/elsewhereTerminals.ts`, `src/App.tsx`.
- Unit tests beside the model, and `e2e/automations-ui.spec.ts`.
- No server, protocol or stored-state change.
