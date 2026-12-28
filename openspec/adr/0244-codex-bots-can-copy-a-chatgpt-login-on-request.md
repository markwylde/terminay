# ADR-0244: Codex bots can copy a ChatGPT login on request

Status: accepted, supersedes ADR-0091 in part
Date: 2026-12-28
Supersedes: ADR-0091 (decision 4, only for a user-confirmed copy between built-in Codex bots)

## Context

Codex saves its device login in the bot home. The owner wants to use the same ChatGPT login on another Codex bot through the existing credential copy interaction. The vault has no such token to copy.

## Decision

A device with bot write authority can explicitly copy the saved login from one built-in Codex bot to another on the same server. A short-lived offline helper reads one file from the read-only source home and installs a private copy in the destination home. The protocol carries bot IDs and outcomes only. Neither bot is given the other's home. There is no host account access, ongoing link, refresh service or extension-supplied copy command. Claude device logins remain private to their bots.

## Consequences

The user grants the destination and its tools access to the same account. Each bot keeps its own file. Token rotation or revocation can require reauthentication, so the user sees the risk before copying. A shared live mount would allow one bot to alter the other's login. Routing the file through the vault or the renderer would unnecessarily disclose the login beyond the helper.
