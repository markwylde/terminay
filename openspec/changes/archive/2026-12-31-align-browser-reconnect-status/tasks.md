## 1. Browser connection panel

- [x] 1.1 Reproduce a failed browser workspace load on the unchanged production build. Record the Docker Playwright command and output showing “Reconnecting…” with dots, `aria-busy=false` and an alert containing the previous transport error.
- [x] 1.2 Align the browser heading, decorative dots, busy state and separate polite announcement. Verify initial connection, retry backoff, a gated attempt, a settled failure and an incompatible server with Docker Playwright.
- [x] 1.3 Implement plain-language recovery guidance, **Retry now** and collapsed **Technical details**. In Docker Playwright, verify an immediate retry and its announcement via keyboard and touch, coalescing extra requests during an attempt, retained disclosure and focus through retry transitions, and the return to the workspace after the attempt succeeds.
- [x] 1.4 Verify that the diagnostics remain outside the live announcement, are selectable on demand, and wrap without horizontal overflow at desktop and phone viewport widths.

## 2. Verification

- [x] 2.1 Rerun the reproduction in Docker. Run the related connection tests, OpenSpec validation and the requirement coverage check.
- [x] 2.2 Capture desktop and touch screenshots for the pull request. Check dark and light appearance, wrapping and action reachability.
