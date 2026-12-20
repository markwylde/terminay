## MODIFIED Requirements

### Requirement: Opt-in performance logging control

Desktop SHALL provide a performance-logging collector that performs no periodic sampling, stack collection, or Chromium tracing unless the Local server, or a server connected in one of its windows, has diagnostics on. Desktop SHALL NOT offer a control or keep a preference of its own for it. A workspace window SHALL tell Desktop main only whether any server it is connected to has diagnostics on, and main SHALL drop that report when the window closes, navigates, or loses its renderer. When no server has diagnostics on, sampling and any in-progress trace SHALL stop immediately. The collector's output SHALL stay in this device's Diagnostics folder and SHALL NOT be sent to any server. The lightweight always-on metrics collector and the startup phase timeline SHALL be unaffected in either direction.

#### Scenario: First launch default

- **WHEN** Desktop is launched for the first time
- **THEN** performance logging is off and no periodic sampling, stack collection, or Chromium tracing occurs

#### Scenario: Enabling and disabling

- **WHEN** a window is connected to a server whose diagnostics are turned on
- **THEN** `diagnostics.performance.enabled` is written and periodic samples start

#### Scenario: The last such server goes

- **WHEN** the only window connected to a server with diagnostics on closes, and Local's diagnostics are off
- **THEN** `diagnostics.performance.disabled` is written and sampling stops without a relaunch

#### Scenario: Single control

- **WHEN** the user looks for a performance-logging control under This Mac
- **THEN** there is none, and each server's Diagnostics switch governs it

#### Scenario: Browser host

- **WHEN** the workspace is opened from a browser host
- **THEN** no Desktop collector state is reported or changed

#### Scenario: Several servers

- **WHEN** two connected servers have diagnostics on and one is turned off
- **THEN** sampling continues

### Requirement: Diagnostics non-goals

Terminay SHALL NOT perform automatic telemetry, crash upload, hosted log aggregation, or support-bundle submission. It SHALL NOT record terminal sessions, or user interaction beyond the tap positions a server's diagnostics take from its browser clients. It SHALL NOT maintain an always-on Chromium network log, packet capture, protocol trace, screenshot, heap snapshot, CPU profile, or verbose Chromium log; argument-filtered Chromium traces and sampled CPU profiles are written only while performance logging runs. Collecting an error SHALL NOT cause an automatic restart or silent renderer reload. Standalone-server service-manager logging policy is outside this capability.

#### Scenario: Error is collected

- **WHEN** Desktop collects a renderer or main-process error
- **THEN** no automatic restart or silent renderer reload occurs as a consequence

#### Scenario: Collector defaults

- **WHEN** performance logging is disabled
- **THEN** no Chromium network log, packet capture, protocol trace, screenshot, heap snapshot, CPU profile, or verbose Chromium log is produced
