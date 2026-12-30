## 1. Reproduction and fix

- [x] 1.1 Keep the regression test that fails on unchanged code when the returned server reports no attempt. Verify that the fixed model fails the start step at the deadline, raises one notice, allows closing, and ignores a later unrelated outage.
- [x] 1.2 Preserve the reconnect deadline while the original start awaits a matching attempt. Test that an unrelated attempt leaves the deadline running and a delayed match cancels it. Cover a restored request with no active timer, a second drop before expiry, and an ending published after the card is closed.
- [x] 1.3 Run the server upgrade model tests, OpenSpec validation, and spec coverage. Check the full change with lint, type checking, and review.
