## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/bot-files-source-swap.test.mjs`, tagged `// @covers bot-triggers: A file watch follows its path`, driving the real worker. Verify: it fails on unchanged code because changes after a swap are not reported.

## 2. Fix

- [x] 2.1 In `terminay-source`, drop a path's watches on ignored, deletion or a new descriptor, start a new inotify queue on move-self, re-add on every pass, discard events for dropped descriptors, start the debounce on folder events, normalise the path and tolerate vanishing entries. Verify: the test from 1.1 passes.
- [x] 2.2 Add tests for the single-file, include-pattern and trailing-slash cases. Verify: they pass.

## 3. Check

- [x] 3.1 Sync the delta into `openspec/specs/bot-triggers/spec.md`. Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.2 Verify: `openspec validate --all`, lint on the new test, and the existing `bot-sources`, `bot-triggers` and `bot-image` tests of server-core pass.
