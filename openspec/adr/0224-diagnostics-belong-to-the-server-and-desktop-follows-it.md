# ADR-0224: Diagnostics belong to the server, and Desktop follows it

Status: accepted
Date: 2026-12-20
Supersedes: none

## Context

Desktop's performance collector had a device preference, and a server had no
diagnostics switch. A fault on a phone left no evidence, and the only switch a
person could find did not cover it. A second switch on the server would leave
two controls with one name.

## Decision

1. A server owns one diagnostics setting, off by default. It governs what the
   server records and what its clients report.
2. Desktop has no switch. Its collector runs while Local, or any server
   connected in one of its windows, has diagnostics on. Windows tell Desktop
   main one boolean, so main stays protocol-blind (ADR-0047).
3. Output stays where it is produced: Desktop's on the device, the server's
   and its clients' reports on the server. Nothing is uploaded.
4. Client reports are a closed shape of bounded numbers, booleans and fixed
   names, validated by the server.
5. Collection is driven by events. It adds no poll (ADR-0028).

## Alternatives rejected

- **A switch on each side.** Two controls with one name, and a phone has no
  page for the second.
- **Only Local controls Desktop's collector.** A person investigating a remote
  server would turn its switch on and get nothing from the Mac.

## Consequences

- A remote server's switch can start local sampling and traces on a connected
  Mac. It cannot read them.
- A phone fault can be investigated from the server's log.
