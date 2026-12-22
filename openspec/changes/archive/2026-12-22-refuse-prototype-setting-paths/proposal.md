## Why

An agent can break the whole Terminay Server with one `update_settings` call that nobody approves. The path `activityIndicators.__proto__.toString` passes the known-setting check, and writing it assigns the caller's value to the real `Object.prototype.toString` while the approval prompt is still being written (issue #1458). Converting any plain object to a string then throws until the server restarts.

The known-setting check and the path reader and writer follow inherited properties as though they were settings.

## What Changes

- A setting path with a `__proto__`, `prototype` or `constructor` segment is refused.
- A setting is found only through an object's own properties, so a name every object inherits is not a setting.
- A requested value is compared with what Settings keeps through own properties too, so a `__proto__` key inside a value is refused.
- These refusals happen before the approval prompt, in the bounded error an unknown setting gets.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-app-control`: `Settings tools` states which paths name a setting and that planning a refused request changes nothing in the server.

## Impact

- `packages/server-core/src/settings/mcpReach.ts` and `apps/terminay-server/src/mcp/settingsAdapter.ts`.
- A new test, `apps/terminay-server/test/mcp-settings-prototype.test.mjs`.
- No protocol, setting, dependency or visible change for a request that names real settings.
