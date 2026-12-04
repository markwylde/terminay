# 0174 - The UI review looks at the running app

- Status: accepted
- Date: 2026-12-04
- Supersedes: 0157 in part

## Context

ADR-0157 made the UI review a reading of the diff, in a job that built nothing from the pull request. A diff does not show how a screen looks. #854 shipped a header icon 1.5px off the trailing edge (rule 3), and the review passed it.

## Decision

The review runs in CI after the E2E image is built. It starts the pull request's app from that image in one container, and runs the reviewer in a second container that shares the first one's network. The reviewer drives the app through Playwright MCP over Chromium's debugging port, opens what the change affects, and judges what it sees against the rules, including how things line up. Only the reviewer's container holds the review token. The app's container gets no secret, and nothing is mounted from the runner. If the app does not start, the review judges the code and says so. The counted checks stay in their own workflow. The rest of ADR-0157 stands: findings cite a rule and a changed line, an outage does not block, and an author can accept a finding with a stated reason.

## Consequences

The review waits for the E2E image and costs more per run. Visual rules become checkable on every pull request that touches UI, without a scripted test per screen. The report says which screens were looked at.
