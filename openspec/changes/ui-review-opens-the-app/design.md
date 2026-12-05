## Context

ADR-0157 kept the review away from anything the pull request builds, so it judges text. Most visual rules (edges, alignment, sizes) can only be judged on screen. The E2E jobs already build the pull request's app into a content-addressed image, and run it under Xvfb in Docker.

## Goals / Non-Goals

**Goals:** the reviewer sees each screen the change touches, at the widths it affects, and can measure it; the token never shares a container with code the pull request built.

**Non-Goals:** scripted visual tests per screen; screenshots kept as artifacts; reviewing changes that touch no UI file.

## Decisions

- **A CI job after the E2E image.** The `ui-review` job needs `e2e-image` and pulls the same image, so the app is built once. It holds `pull-requests: write` for its comment, as `e2e-image` holds `packages: write`.
- **Two containers from that image.** The app container runs `scripts/ui-adherence/live/session.spec.ts`. That launches the app through the E2E launcher with the stand-in bot service, a sample project and Chromium's debugging port on loopback, and holds it open. The reviewer container shares the app's network (`--network container:`), so it reaches that port and nothing else is exposed. Only the reviewer container gets the review and comment tokens. The checkout is copied in with `docker cp`, not mounted.
- **Playwright MCP over CDP.** The reviewer gets `@playwright/mcp` with `--cdp-endpoint`, allowed as `mcp__app`. Tools that leave the app, run code outside a page, or touch files are denied: navigate, navigate back, close, run code, file upload, drop.
- **The prompt sends it in.** With an app, the prompt tells it to open every affected screen, state and width, look, and measure. Rules marked "Checked by: test" are no longer excluded, and something seen breaking a rule may be blocking. It lists what it opened in a new `screens` field, shown in the report.
- **An app that will not start does not stop the review.** After four minutes without a ready file, the review runs on the code alone. It reports "Not seen running" with the reason.
- **Budget.** Live reviews are capped at 8 USD and 14 minutes a try, and the job at 45 minutes.

## Risks / Trade-offs

- Slower: the review now waits for the E2E image (about 15 minutes on a cold cache) → it runs in parallel with the E2E shards, which wait for the same image.
- Cost: screenshots cost more than text → the cap rises to 8 USD, and only pull requests that change UI files are reviewed.
- The model may miss a screen or misjudge one → it lists what it opened, so a reader can see what was not looked at.
- The pull request's built code shares a network namespace with the reviewer → the reviewer listens on nothing, and the app container gets no secret.

## Open Questions

None.
