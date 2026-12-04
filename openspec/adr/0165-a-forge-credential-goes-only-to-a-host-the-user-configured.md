# ADR-0165: A forge credential goes only to a host the user configured

Status: accepted
Date: 2026-12-04

## Context

Forge extensions detect a forge from a repository's remote URL, and for a
self-hosted forge they confirm it with an unauthenticated probe of the remote
server. Both inputs are controlled by whoever wrote the remote URL and runs
that server. `terminay-github` sent `GH_ENTERPRISE_TOKEN` to every origin the
probe called GitHub Enterprise Server, so any server that answered the probe's
header received the token (issue #754).

## Decision

A credential that is not tied to one origin by where it was found, such as an
environment variable, is sent only to a host the user configured: one named by
the forge CLI's own host setting (`GH_HOST` for `gh`) or listed in the CLI's
credential file. Detection decides whether a remote is a forge; it never
decides whether a remote receives a credential. Credentials found per host (a
CLI login for that host, a token stored through sign-in for that origin) are
already bound to their host and stay as they are.

## Consequences

- Opening a repository whose remote points at an unknown server cannot leak an
  ambient token, whatever that server answers.
- A user who relies on an environment token for a self-hosted forge must also
  name the host the way the forge CLI requires, or sign in.
- Future forge extensions apply the same rule to their environment tokens.
