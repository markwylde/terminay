## 1. Reproduce the navigation bug

- [x] 1.1 Add the Chromium regression test with Chat and Settings kept mounted. Verify on unchanged product code that Settings displays session B when Chat requests session A a second time.
- [x] 1.2 Cover a repeated Needs you focus request after Back to the Sessions list at 390px. Verify on unchanged product code that detail fails to reopen.

## 2. Apply each session request

- [x] 2.1 Give each incoming request distinct identity and consume it in Sessions. Verify that a repeated desktop request selects A and immediately re-reads the list. Verify that a repeated phone request opens the detail and that going to Settings places and back leaves the list open.
- [x] 2.2 Sync the new requirement to the main spec and tag its tests. Verify that specification coverage and the specification link test pass.
- [x] 2.3 Build the renderer workspace dependencies. Verify that both Bots UI shards, lint, typecheck, UI rules and OpenSpec validation pass.
