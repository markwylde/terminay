## 1. Shortcut capture

- [x] 1.1 Render the recording row and pointer-specific instructions from #1754. Verify desktop and mobile screenshots and check the copy at narrow mouse and wide touch sizes.
- [x] 1.2 End capture and restore focus on Cancel or Escape. Verify the original binding, restored row, and normal Tab navigation after both cancellation paths. Verify that a supported replacement saves and releases capture.

## 2. Verification

- [x] 2.1 Keep the touch reproduction asserting that the listening state clears, the binding stays intact, and Record has focus. Test clicking Cancel in browser and Desktop, and Escape and replacement on Desktop. Tag coverage for the recording requirement and run both suites via Docker `npm run test:e2e`.
- [x] 2.2 Run lint, typecheck, UI adherence, OpenSpec validation and requirement coverage checks.
