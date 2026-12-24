# ADR-0233: End-to-end tests share a running app

Status: accepted
Date: 2026-12-24

## Context

854 of 1,099 end-to-end tests each started their own Terminay. Starting took about 2.3 seconds of each test's hooks, often longer than the test's own work, and the suite was most of a pull request's runner time (change `share-app-between-e2e-tests`).

## Decision

1. **A test that needs nothing from the launch takes a running app** from an earlier test in its worker. Specs are listed explicitly; a new spec starts its own app until it is listed.
2. **The app is put back by the product's own operations**, reached through a hook that exists only under `TERMINAY_TEST=1`.
3. **An app that cannot be shown to be clean is replaced.** Saved state is compared with what the app started with, and a failed test always ends its app.
4. **Sharing never crosses workers**, and no shared app runs beside a test's own app.

## Rejected alternatives

- **Skip the run on `main` when its tree matches the pull request.** The owner wants `main` validated by a fresh run.
- **Remove or merge tests.** The coverage is why releases rarely break.
- **Start from a warm profile.** It saved about a tenth of a start.

## Consequences

- A leak between tests is possible where it was not. The replacement rule, the log lines and the isolation spec limit it.
- Tests of start-up, relaunch, prepared data or a special environment keep their own app.
