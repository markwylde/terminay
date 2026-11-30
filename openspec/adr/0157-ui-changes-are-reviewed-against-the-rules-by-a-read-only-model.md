# 0157 - UI changes are reviewed against the rules by a read-only model

- Status: accepted
- Date: 2026-11-30
- Supersedes: none

## Context

Most UI rules cannot be checked by a pattern or a measurement; they need the change to be read. Reviews by people and agents did not apply the rules consistently. A model reviewer on the pull request can, but it holds a credential and reads untrusted text.

## Decision

A separate Gitea workflow reviews each pull request's UI changes with Claude Sonnet against `packages/design-system/rules` and fails on a blocking finding. Exact things are counted in source instead and may not grow. The reviewer can only read files, gets only its own token, and answers in a fixed shape; findings must cite a rule and a changed line. The token is given to one step in a job that installs and builds nothing from the pull request. A review that cannot run reports so and does not fail. An author may accept findings with a stated reason, shown in the report.

## Consequences

Pull requests that touch UI wait for one model call. A wrong finding costs a reason in the description, not a blocked merge. The rules files are the reviewer's only source, so changing a rule changes the gate. An outage at the provider removes the review, not the counts.
