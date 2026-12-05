## Why

A terminal running OpenCode shows no agent and a yellow "working" dot that never clears. Agent detection belongs to all-your-agents, but OpenCode 2 cannot be detected from the outside: one shared daemon owns every session, and nothing links a TUI to the session it shows. The only link is what the TUI writes to its own terminal, OSC 7501 program status records, which it sends only after the terminal answers a capability query. Only the PTY owner (Terminay) can answer that query and see the records.

all-your-agents is gaining terminal hints and an OpenCode provider (`add-opencode-provider-and-terminal-hints`). Terminay has to answer the query and hand the library the records.

## What Changes

- The server answers the OSC 7501 capability query on the program's PTY, and the reply is not user input (ADR-0182).
- The server forwards OSC 7501 program status payloads from each terminal to running session sources, with an opaque terminal id and the terminal's shell pid, plus a notice when the terminal ends. It keeps a small replay state per terminal so a source that starts late sees current state. No other terminal output is forwarded.
- The extension API gains `onTerminalProgramStatus` on the session source start context (API 3.9.0), authorized by the existing `agent-observation` permission.
- The built-in agents extension declares an OpenCode harness mapped to the library's `opencode` provider, subscribes once per library instance, attaches each terminal to it and forwards the records. It passes `OPENCODE_DB` through, publishes OpenCode's capability matrix row, and pins the all-your-agents release that ships the provider.
- OpenCode sessions bind to their terminal by process ancestry like every other agent, because the library reports the TUI's pid.
- The terminal-activity reducer does not interpret program status: agent state comes from the library.

This change folds in the unmerged `opencode-program-status` draft from the same branch, which is withdrawn.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-activity-signals`: the server answers the OSC 7501 capability query.
- `extension-platform`: session sources may receive terminal program status records, under `agent-observation`; the API exclusion names this exception.
- `builtin-agents-extension`: OpenCode becomes a supported harness, and the extension feeds terminal records to the library.
- `agent-status-and-sidebar`: the bundled source reports OpenCode.
- `agent-provider-conformance`: a harness that is live only through terminal records has no External case.

## Impact

- `packages/server-core`: activity parser, activity service, terminal service reply path, composition routing, extension host protocol.
- `packages/extension-api`: new start-context member, record types and limit, version 3.9.0, fixtures, README and the tests that assert the version.
- `extensions/builtin-agents`: harness list, manifest, record forwarding, README matrix, library version; `server-core` catalog description.
- `e2e/extension-agent-runtime.spec.ts`: OpenCode Agents-pane coverage.
- Depends on the all-your-agents release with the provider and its fixture driver. Archive after `add-antigravity-agent-support`, which modifies the same harness requirements.
