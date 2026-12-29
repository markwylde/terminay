## 1. Reproduction

- [x] 1.1 Run the recovery tests against main with delayed status markup. Verify the new case finds an empty status after the deadline and the four existing cases pass.

## 2. Implementation

- [x] 2.1 Publish the overdue status when its element appears and stop observing when the entry settles. Verify with the same delayed-markup test, late-markup success, and a failure that settles before the status element arrives.
- [x] 2.2 Drive the two ordinary slow-entry tests across the ten-second boundary using the browser clock. Verify both success and failure clear progress.

## 3. Verification

- [x] 3.1 Run the complete server entry recovery Docker suite, verify the built bundle contract, and validate OpenSpec and specification coverage.
