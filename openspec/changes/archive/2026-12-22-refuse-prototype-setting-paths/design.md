## Context

`update_settings` takes dotted paths. The server plans the request (`planSettingsUpdate`) twice: once to write the approval prompt, before the user answers, and again to commit. The agent is untrusted, so planning crosses the MCP privilege boundary: nothing it sends may change server state before the user allows it.

The top segment is checked against the allow-list. Deeper segments are only checked by reading the path in the defaults or current settings, and that read follows the prototype chain, as does the write.

## Goals / Non-Goals

**Goals:** no `update_settings` path reads or writes through a prototype.

**Non-Goals:** `get_settings`, and the Settings window's `settings.update` and `settings.reset` operations. Those come from the user's own trusted clients, not from an agent. Their path reader still follows the prototype chain below the first segment, which is a known limitation this change leaves.

## Decisions

Two independent guards, so one mistake does not reopen the hole:

1. `mcpSettingPathRefusal` answers `invalid` for a `__proto__`, `prototype` or `constructor` segment, checked with the segment pattern and so before the allow-list. It is the one path rule every MCP caller shares. The check belongs here and not in `parseUpdateSettings`, because the approval prompt is planned without the parser.
2. `readPath` and `writePath` follow only own properties (`Object.hasOwn`). This also refuses `toString`, `hasOwnProperty` and every other inherited name without listing them. `writePath` creates a plain object where a segment is not an own object. `keeps` compares only own properties of the normalised value.

Freezing `Object.prototype` in the server was rejected: it changes behaviour for every dependency to fix one input check.

## Risks / Trade-offs

A real setting named `constructor` or `prototype` could not be changed through MCP. None exists and none is planned.
