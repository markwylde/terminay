# Design

## Context

`automations.upsert` takes `expectedRevision`, which is the revision of the
whole automation collection, not of one definition. The editor passes the
projection's current revision, which follows every change event.

## Goals / Non-Goals

- Goal: the editor never overwrites a change to the automation it edits.
- Non-goal: protocol or server changes; the enabled switches in the list and
  detail, which send one field and are unaffected.

## Decisions

- **Hold what the form was read from.** The editor keeps the revision and
  definition it opened with, and saves against that revision.
- **Tell a real conflict from an unrelated one on the client.** Because the
  revision is collection-wide, a refusal is followed by a fresh read. If the
  edited definition (name, enabled, trigger, action, settings) is unchanged, the
  save is made again at the new revision, up to three times. Definitions are
  compared rather than form values, which round the run time limit to minutes.
- **Alternative: a revision per automation on the server**, as ADR-0153 does
  for bot triggers. It would also serve other callers, but changes the stored
  format and protocol, which this defect does not need.
- **Never offer to overwrite.** The notice offers only loading the newer copy,
  which replaces what was typed, and says so. Cancel stays available.
- A new automation has nothing to overwrite and is sent without a revision.

## Boundaries

No security or architecture boundary is crossed: the server remains the
authority that refuses stale writes.

## Risks

- A collection that changes faster than three attempts saves nothing and says
  so; pressing Save again retries.
