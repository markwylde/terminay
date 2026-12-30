## Why

Saving a large macro library can report failure after the server stores the change, and other open windows can miss that change. The editor also sends a full-library replacement that can outgrow the same 64 KiB header before the command reaches the server.

## What Changes

- Allow macro definitions and full-library replacements to travel in command bodies.
- Return the committed snapshot to the saving client when it fits the protocol body and frame budgets.
- Tell subscribed clients to reload when a macro change cannot fit in an event frame.

## Capabilities

### Modified Capabilities

- `macros` gains coverage for saving and observing libraries above the protocol header limit.
- `server-runtime-and-protocol` defines body-carried JSON command results and resynchronization when a subscription event exceeds frame limits.

## Impact

The shared macro client, server macro operations and framed transport change. Existing macro storage and revision rules continue to apply. The existing Macros window uses the corrected protocol through its shared client.
