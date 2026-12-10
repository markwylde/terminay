# ADR-0192: Every server host composes the file surface from server-core

Status: accepted
Date: 2026-12-10

## Context

Terminay has two server hosts: the standalone server
(`apps/terminay-server`) and the server embedded in Desktop
(`electron/serverTerminalAuthority.ts`). Both serve the same workspace UI. A
client's file viewer calls the same file operations whichever host it reaches.

Most file operations are adapters in `@terminay/server-core` that both hosts
register. The Git diff projection, mutation-revision query and sparse save
were written as private methods of the embedded authority instead, so the
standalone server never registered them. Every Diff request on a standalone
server failed with `unknown operation` (issue #1004). Nothing checked that the
two hosts offered the same file surface.

## Decision

1. **Every file operation the file viewer calls is a server-core adapter.**
   A host registers it through the adapter's `operations()` and supplies only
   host composition: project resolvers, the folder scope resolver, the Git
   service, and privileged writers. A host does not implement a file operation
   handler itself.
2. **Both hosts register the same file surface.** An operation one host offers
   and the other does not is a defect, unless a spec says the operation belongs
   to one host only.
3. **A test proves the standalone surface.** A test on a started standalone
   server checks that every operation `FileViewerClient` names is registered,
   and a new or changed file operation gets a test that calls it there.

Alternatives rejected:

- **Copy a handler into each host.** Two copies of a containment check drift
  apart; the missing standalone diff was that drift.
- **Compose the whole file surface inside `createServerCoreComposition`.**
  The hosts build their per-project resolvers, folder scopes and storage
  differently. Moving that is a larger change than this decision needs; the
  adapter boundary already keeps handler code in one place.

## Consequences

- A new file operation is written once and is served by both hosts.
- Host-specific code shrinks to composition, and so do the places where
  path containment can drift.
- Moving a handler into server-core means moving any Node-only helper it uses
  out of `electron/`, as the sparse writer was.
