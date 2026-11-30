## Context

`packages/design-system/rules` holds 62 rules. Some are exact and can be counted in source. Most need a reader: whether a button is a bare icon, a word is one of the eight statuses, a size is formatted by hand. The left edge and control sizes are already measured by `e2e/design-system.spec.ts`.

## Goals / Non-Goals

**Goals:** a pull request cannot add what the rules forbid without someone seeing it; the report names the rule, the line and the fix; the check never needs the product built.

**Non-Goals:** judging code the pull request does not change; replacing the measured tests; reviewing anything but UI rules.

## Decisions

- **Its own workflow.** `ci.yml` is held to a read-only token by a contract test. The review writes one comment, so it lives in `ui-adherence.yml` with `pull-requests: write` on its one job.
- **Counts are totals in `scripts/ui-adherence/counts.json`.** A count above the record fails. A count below it also fails until recorded, so the record cannot go slack. Comments and tests are not counted.
- **The reviewer only reads.** It runs as `claude --print` with `Read`, `Grep` and `Glob`, no MCP servers, no project settings, and an environment of `PATH`, `HOME` and the token alone. It answers through a JSON schema. Findings naming no rule from 1 to 62, or a file the change does not touch, are dropped.
- **Blocking is for plain breaks.** The reviewer marks a finding blocking only when the rule's text forbids what the line does. What needs a look at the screen is reported as "Check" and does not fail.
- **A review that cannot run does not fail.** No token, an outage or a malformed answer reports "Not reviewed" with a warning, after one retry. The counts still gate. An outage at the provider must not stop every merge.
- **Security boundary: the token and pull-request code.** Gitea gives no secrets to pull requests from forks, so those are reported as not reviewed. For branches in the repository, the token is in the environment of one step; no dependency is installed and nothing from the pull request is built in the job. Text the reviewer writes is stripped of table breaks, markup and mentions, and both tokens are removed from the report before it is printed or posted. Reads of `/proc`, `/etc` and home directories are denied to the reviewer.
- **Override in the open.** The author can accept findings with a reason in the description. The comment keeps the findings and shows the reason.

## Risks / Trade-offs

- A model can be wrong → blocking is narrow, findings must cite a rule and a changed line, and the override exists.
- The same change can be read differently on two runs → the report is replaced on each push, so the latest reading stands.
- Screens not yet converted break rules today → only changed lines are judged, and counts start from today's totals.
- Cost → one Sonnet call per pull request that touches UI files, capped at 3 USD and 13 minutes; none otherwise.

## Open Questions

None.
