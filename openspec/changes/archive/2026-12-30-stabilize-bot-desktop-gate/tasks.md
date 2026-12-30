## 1. Baseline and implementation

- [x] 1.1 Record run 36954 and the unchanged real-container failures at 0.25 CPU, and record the Chromium and Mesa controls in the design.
- [x] 1.2 In the real container, verify socket and WM readiness before Chromium starts. Require its visible managed window, health, CDP and screenshot before checking the creative apps with Chromium present.
- [x] 1.3 In `python3 -B -m unittest discover -s extensions/builtin-agents/test/bots -p 'test_desktop_*.py'`, exercise foreign and changed PIDs, unmapped, blank and disappearing clients, multiple owned windows, browser title matching, early process exit and bounded X probes. Confirm the real runner invokes this discovery.

## 2. Verification

- [x] 2.1 Pass the controlled CPU reproduction and a real post-first-frame X-tree stress test that fails on the unchanged gate. Run the normal production-image desktop gate three times consecutively, each bounded, and confirm all 13 app captures and the Chromium checks.
- [x] 2.2 Run `npm run test:bots:mcp-real`, `node scripts/spec-coverage.mjs`, and `openspec validate --all`. Confirm the native and ownership suites execute. Track the PR head's CI statuses in the issue workflow.
