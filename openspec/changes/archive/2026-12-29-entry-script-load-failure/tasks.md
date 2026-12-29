## 1. Browser startup recovery

- [x] 1.1 Add the startup recovery markup and entry load handler. Verify the relative helper and generated module order in the built HTML and the helper's manifest entry. Exercise the existing native paint and framing contracts.
- [x] 1.2 Add the ten-second status message and clear it on success or failure. Hold the production entry response in Chromium until progress appears, then test successful startup and the transition from progress to failure.
- [x] 1.3 Run the tagged Chromium regression in the browser-workspace project. Apply the actual bundle CSP to the fixture page and test the explanation, visible keyboard focus, repeated failure while blocked, and successful keyboard Reload once the request is available.
- [x] 1.4 Check narrow layout and a 44px touch target. Use the optional E2E review-image helper to capture desktop and mobile recovery screenshots.

## 2. Verification

- [x] 2.1 Run the repository lint, typecheck, spec coverage, width-cap check, relevant bundle and startup tests, and `openspec validate --all`. Record the baseline failure and passing regression.

Include the reproduction and screenshots in the pull request. Verify all CI statuses on its current Gitea head before handing it over.

### Regression baseline

```sh
~/work/terminay-bin/heavy.sh npm run test:e2e -- e2e/server-entry-recovery.spec.ts --grep "a failed server entry request offers keyboard recovery"
```

On unchanged product code at `9a1545610`, Chromium intercepted the compiled entry request and the assertion failed after 12,500 ms with `Error: element(s) not found` for the “Terminay couldn’t load” heading. Playwright reported one failed test.

With recovery implemented, the same command reported `1 passed (3.8s)`. The regression saw recovery twice with the request blocked and opened the workspace when Reload was activated after removing the block.
