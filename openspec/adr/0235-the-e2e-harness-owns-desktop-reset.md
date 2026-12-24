# ADR-0235: The E2E harness owns desktop reset

Status: accepted
Date: 2026-12-24
Supersedes: ADR-0233, decision 2 only

## Context

The shared desktop fixture needs to close projects and restore settings between tests. ADR-0233 put this operation in the application behind an environment variable. That made test setup part of the shipped main process.

## Decision

Launch shared Electron tests through a harness entry point. It imports the normal compiled main module and uses its main-process services to capture initial state and restore it through existing operations. The harness alone installs the reset operation. No renderer API, IPC handler or server endpoint gains reset privileges.

## Consequences

The harness must follow the application's startup metadata and service interfaces. Tests that exercise launch behaviour continue to use the ordinary entry point. The isolation test verifies that two successive tests see the same process and a clean workspace.
