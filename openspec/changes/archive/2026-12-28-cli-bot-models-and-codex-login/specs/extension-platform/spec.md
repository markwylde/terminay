## MODIFIED Requirements

### Requirement: Bot agent registration and runtime

At activation, an extension SHALL register each declared bot agent with `context.agents.registerBotAgent(id, runtime)`, which SHALL return a disposable registration. Registration SHALL be refused for an undeclared id, for a duplicate id, and after deactivation.

The runtime SHALL implement:

- `models(signal)`: returns the agent's selectable models, at most 64, each with an id and a display name, or an empty list when the contribution declares `modelSource` as `native-cli`;
- `status(signal)`: returns ready, or not signed in with a bounded detail;
- `launch(request, signal)`: receives the chosen model id, or Default. It returns a bounded non-secret launch environment. Native command arguments and model selection SHALL be assembled by the host.

The host SHALL validate and bound every result, and SHALL cache `models` per activation. A call that times out, throws, or returns an invalid result SHALL report the agent as unavailable and SHALL fence it: while fenced, `models` and `launch` SHALL report unavailable without calling the runtime, and the cached models SHALL be discarded. The host SHALL call `status` on the runtime even while the agent is fenced, and a valid `status` answer SHALL lift the fence. A call that fails after a later `status` answered SHALL NOT fence the agent, and a failed `models` call SHALL NOT be cached. No failure SHALL leave the agent unavailable for the rest of an activation. The extension SHALL NOT start, stop, or speak to the agent process.

A contribution MAY declare `modelSource` as `native-cli`. The host SHALL reject any other explicit source. For this source the host SHALL resolve choices using the declared native driver after the extension reports available. Only the host SHALL choose or run the catalog command. The runtime cache SHALL NOT freeze the CLI catalog for an activation.

#### Scenario: Native model source

- **WHEN** a contribution requests native CLI discovery and supplies a command as its model source
- **THEN** manifest validation fails

#### Scenario: Models listed

- **WHEN** a user opens the model picker for a bot whose agent is Codex
- **THEN** the host obtains the models through the Codex CLI and the picker lists Default plus those models

#### Scenario: Extension child crashed

- **WHEN** the extension contributing a bot's agent has crashed and is in backoff
- **THEN** the agent is shown as unavailable, and its bots start no new session until the extension is running again

#### Scenario: One call misses its deadline

- **WHEN** a bot agent's `status` call misses its deadline once and the next `status` call answers ready
- **THEN** the first check reports the agent unavailable and the second reports it ready, without the extension being restarted

#### Scenario: A failure fences models and launch

- **WHEN** a bot agent's `status` call fails
- **THEN** its `models` and `launch` report unavailable without calling the runtime until a later `status` call answers, after which models are asked for again
