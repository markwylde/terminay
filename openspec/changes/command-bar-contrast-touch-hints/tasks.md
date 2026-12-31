## 1. Reproduction

- [x] 1.1 Run the focused Docker browser test on the unchanged renderer. Record its measured placeholder contrast and its touch failures for the pull request.

## 2. Implementation

- [x] 2.1 Apply the secondary text colour to the prompt and help. Verify the prompt, active description and active keycap contrast in both appearances with the Docker browser test.
- [x] 2.2 Show Close with a touch-sized target, hide keyboard-only hints and wrap descriptions for a coarse pointer. Verify the touch layout and dismissal at 390 px and verify hint visibility at both sizes for each pointer type. Exercise keyboard navigation, Enter and Escape for both pointer types.

## 3. Verification

- [x] 3.1 Run the focused E2E test again, lint, typecheck, UI adherence, the width rule, OpenSpec validation and the requirement coverage check.
- [x] 3.2 Capture and inspect dark and light screenshots at 1120 px with a mouse and 390 px with touch. Collect them and the before and after results for the pull request.
