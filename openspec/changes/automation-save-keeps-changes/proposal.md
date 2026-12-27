# Saving an automation keeps changes made elsewhere

## Why

An editor held open while another client changes the same automation writes
every field back as it was when the editor opened, including the enabled switch,
and reports success (issue #1494). The editor saves with the newest revision it
has seen rather than the one its form was read at, so the server's conflict
check always passes.

## What Changes

- A save carries the revision the form was opened from.
- A refused save is made again only when the automation being edited still
  matches what the form was opened from, so a change to another automation does
  not block it.
- Otherwise nothing is written, the editor says the automation changed
  elsewhere, keeps what was typed, and offers to load the newer copy.

## Capabilities

### Modified Capabilities

- `automations`: adds "Saving keeps changes made elsewhere", and "The editor's
  Save always answers" defers to it for this refusal.

## Impact

`src/workspace/automations/` only. No protocol or server change.
