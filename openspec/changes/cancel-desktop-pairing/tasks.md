## 1. Reproduction

- [x] 1.1 Reproduce the post-cancellation workspace switch in the focused pairing test on unchanged product code and record the failure.

## 2. Host cancellation

- [x] 2.1 Propagate the pairing signal through reconnect and launch preparation. Test cancellation that interrupts connect, late transport completion, and loss or recovery callbacks from the cancelled attempt. Check the host wiring closes transports on preparation failure or cancellation.
- [x] 2.2 Retire the attempt at the window switch boundary, before touching auxiliary windows or transferring transport ownership. Check that the target and its auxiliary windows are untouched until the cancellation fence, and test that a late cancel cannot abort the handed-off transport or retire a replacement attempt.

## 3. Verification

- [x] 3.1 Run the same reproduction again and verify that the profile is saved, the workspace does not switch, and cancellation emits neither success nor connection loss.
- [x] 3.2 Run lint, type checking, spec validation, the Desktop pairing suite, and the existing remote window-switch and application IPC contract tests.
