## ADDED Requirements

### Requirement: A command default may set environment for its command alone

Since extension API 3.11, an applying terminal command default resolution MAY carry `commandEnvironment`, alone or with arguments or environment. It SHALL follow the name and value rules of command default environment, and every value SHALL be non-empty. The host SHALL treat a resolution that breaks these rules as does not apply.

#### Scenario: Command environment alone

- **WHEN** a resolution applies with only `commandEnvironment`
- **THEN** the registry holds the default

#### Scenario: Reserved name

- **WHEN** `commandEnvironment` names a `TERMINAY_` variable or has an empty value
- **THEN** the host treats the resolution as does not apply

## MODIFIED Requirements

### Requirement: Terminal command defaults permission

A terminal command default SHALL require the `terminal-command-defaults` permission. `terminal-command-defaults` SHALL authorize registering the declared command defaults and reporting, for each, whether it applies and which arguments, environment and command environment it adds. It SHALL NOT grant client authority, terminal input or output, the ability to create, read, or write a terminal, shell code, or working directory, or direct canonical-store mutation.

#### Scenario: Missing permission

- **WHEN** a package declares a terminal command default without `terminal-command-defaults`
- **THEN** manifest validation fails

### Requirement: Terminal command default contribution and registration

A package SHALL declare each terminal command default under `contributes.terminalCommandDefaults`. Each declaration SHALL carry a namespaced id, the command name it applies to, and optionally the harness it belongs to, named by the id of a session source the same package declares and a harness id that source declares. The command name SHALL be fixed by the manifest and SHALL meet the command-name rules of the terminal command defaults registry.

At activation the extension SHALL register each declared command default through `context.terminals.registerCommandDefault(id, runtime)`, which SHALL return a disposable registration. Registration SHALL be refused for an undeclared id, a duplicate id, or a registration after deactivation. The runtime SHALL implement `resolve(signal)`, which returns either applies with what the default adds (arguments to place before the user's arguments, environment, command environment, or several of these), or does not apply with a bounded reason.

The host SHALL include a command default in the registry only while its extension is active, it is registered, its harness, when it names one, is switched on, and its last resolution reported that it applies with additions that meet the registry's rules. The host SHALL NOT call `resolve` for a command default whose harness is switched off. The host SHALL resolve on registration and whenever the harness is switched on, SHALL bound how long `resolve` may run, and SHALL treat a timeout or failure as does not apply. The host SHALL NOT wait for resolution while launching a terminal; a launch uses the registry as it stands.

#### Scenario: Registering a declared command default

- **WHEN** an extension registers a command default id its manifest declared
- **THEN** the registration is accepted and returns a disposable registration

#### Scenario: Harness switched off

- **WHEN** a command default names a harness and that harness is switched off
- **THEN** it is not in the registry and its `resolve` is not called

#### Scenario: Resolution reports an argument that is not a flag

- **WHEN** a command default's `resolve` returns the argument `exec`
- **THEN** the host treats it as does not apply

#### Scenario: Extension disabled

- **WHEN** the extension that contributes a command default is disabled
- **THEN** the command default leaves the registry and new terminals no longer receive it
