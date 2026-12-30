## 1. Reproduce

- [x] 1.1 Run the 16 KiB ANSI read regression on the unchanged server core and record the missing-prompt assertion. The bounded test ran with eight passing tests and one failure: `a shortened ANSI read must include the current prompt`.

## 2. Implement

- [x] 2.1 Bound complete ANSI serializations by removing oldest scrollback first. Verify that the regression retains the prompt, replays the screen, preserves inherited color, and reports exact omitted bytes and rows. Check the exact-fit boundary and alternate-screen mode when scrollback alone is too large.
- [x] 2.2 Return a safe fragment when the screen alone exceeds the budget. Replay a shortened alternate-screen fragment with blank rows below the prompt and test tiny budgets, multibyte suffixes, and complete control-sequence boundaries. Tag the truncation regression for spec coverage.

## 3. Verify

- [x] 3.1 Run terminal output tests with `node --test --test-force-exit --test-timeout=120000`, plus server-core checks, OpenSpec validation, and spec coverage.
