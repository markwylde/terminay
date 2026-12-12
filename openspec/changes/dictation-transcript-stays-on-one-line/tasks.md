## 1. Reproduce

- [x] 1.1 Add a test to `packages/server-core/test/dictation-matrix.test.mjs` where the provider returns `"echo one\nrm -rf build\r\n\r\n and\t\tthen"` with append-newline off, asserting the PTY receives and `result.text` is `"echo one rm -rf build and then"`, and a second reply `"\n first\rsecond \n"` with append-newline on, asserting the PTY receives `"first second\n"`. Verified on unchanged code by `npx turbo run build --filter=@terminay/server-core...` then, in `packages/server-core`, `timeout 300 node --test --test-force-exit --test-timeout=120000 --test-name-pattern="collapses provider line breaks" test/dictation-matrix.test.mjs`, which fails because the newlines and tabs reach the PTY.

## 2. Fix

- [x] 2.1 In `normalizeTranscript` (`packages/server-core/src/aiService/dictation.ts`), map `[\r\v\f\u0085\u2028\u2029]` to `\n` before `stripTerminalControls`, trim before and after removing fences and labels, then replace each `[ \t\n]+` run holding a tab or line feed with one space in a single linear pass. Verified by the 1.1 command passing after rebuilding.

## 3. Scenario coverage

- [x] 3.1 Extend the dictation tests to cover the remaining delta scenarios: `result.text` without the appended newline; leading and trailing breaks with append-newline off (`"\t\nhello\r\n"` → `"hello"`); a standalone tab and spaces around a break (`"foo\tbar  \n  baz"` → `"foo bar baz"`); `\v`, `\f`, `\u0085`, `\u2028`, `\u2029` as separators; a whitespace-only reply rejected with `empty_output` and no write for both append-newline settings; a fenced reply starting with a line break; and two plain spaces kept. Verified by the 1.1 command (with a pattern matching the new tests) passing.

## 4. Validation

- [x] 4.1 `openspec validate dictation-transcript-stays-on-one-line --strict` passes, and `openspec validate --all` reports no failure in this change. Verified by running both.
- [x] 4.2 In `packages/server-core`, `timeout 1200 npm run test:ci` passes; at the repo root, `timeout 900 npm run lint` and `timeout 900 npx turbo run typecheck --filter=@terminay/server-core` pass. Verified by all exiting 0.
