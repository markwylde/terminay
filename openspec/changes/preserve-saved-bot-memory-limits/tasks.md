## 1. Preserve saved memory

- [x] 1.1 Add a Chromium regression for opening Environment with 256 MiB saved. Run it against the unchanged implementation and record the unexpected write of 322,122,547 bytes.
- [x] 1.2 Format the saved memory in GiB with enough decimal places to round-trip to the saved byte count. Run the same regression test and verify that the page sends no save.
- [x] 1.3 Verify the displayed value and no save at both supported memory bounds, preservation of an odd byte count when changing CPUs, and intentional memory saves. Reopen a saved 0.3 GiB edit and verify that it shows 0.3 without sending another write. Run the Environment settings tests.

## 2. Verify the change

- [x] 2.1 Run lint, typecheck, OpenSpec validation, and spec coverage.
- [x] 2.2 Capture the saved 0.25 GiB field in both themes for the pull request.
