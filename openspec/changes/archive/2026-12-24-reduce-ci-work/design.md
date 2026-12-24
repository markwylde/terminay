## Context

In run 35685 the ordinary suite took 8.7 minutes over eight workers. The two settings collections cases alone spent 46 worker seconds opening settings and capturing review material. Bot journeys took 543 worker seconds.

## Goals / Non-Goals

Spend less CPU per verified change. Keep all gates, zero retries and the ordinary production entry points.

## Decisions

Use the Playwright retention policy to decide whether to create optional review galleries. Always render and check the UI. Move portable cases to the isolated Chromium fixture that uses the production workspace bundle and the standalone loopback protocol. Keep native and relaunch scenarios in Desktop. Keep all fixture controls outside the privileged application.

## Risks / Trade-offs

An extra image can mask a synchronization race. Verify under parallel load with capture disabled and wait for observable UI state. Compare CPU consumption and wall time separately because the runner fleet varies.

## Isolation under load

A three-worker run exposed an intermittent tear-off failure. The main process observes the native cursor independently of Playwright's page mouse. Hold the tab until the drag window exists, set the release point explicitly, and restore the original Electron cursor method before reusing the app. The isolation spec leaves a fake point behind and checks it is gone in the same process.

## Local verification

Discovery matched all 1,102 original identities. The browser project now runs 111 cases, including 84 more from linked folders, the compact drawer, documentation, Home overflow and macro editing. The visual checks drive each gallery through one Settings window. Reset restores the original URL before reloading a shared app, so a route test cannot leave the next test waiting for a terminal on an auxiliary page.

Use the headless Chromium shell in routine jobs. The local dependency image measured 2.75 GB compared with 3.18 GB before. The application image measured 3.08 GB compared with 3.51 GB. A headed or debug launch fetches the full browser. The script suite consumes the verified image, container smoke can start independently, and the standalone archive producer stages the CLI fixture for systemd alongside its checksums. The first remote run will pay for a new dependency base.
