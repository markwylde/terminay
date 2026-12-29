## 1. Reproduction

- [x] 1.1 Add a one-shot read refusal to the Chromium chat harness and run the edit regression against unchanged production code. Confirm that the refused read removes the row and reconnect requests a cursor past the edit.

## 2. Recovery

- [x] 2.1 Distinguish a confirmed missing message from other event read failures and keep the cursor for unfinished pages. Offer Reload messages until the read recovers. Guard both outcomes of a read from a replaced connection. Run the original regression and confirm that the row survives and receives its edit.
- [x] 2.2 Make the harness return the server's missing-message error. Cover a new post missed during a disconnect, an updated thread summary recovered on a later notification, manual reload, and a missing row followed by another event on the same page. Verify the transcript and tag the tests with the Chat recovery requirement.
- [x] 2.3 Hold a message read until its connection has been replaced and the new one has caught up. Verify that a late reply or rejection preserves the newer message and leaves the new connection's cursor in use.

## 3. Validation

- [x] 3.1 Build the workspace dependencies, then run `npm run test:bots-ui`, `npm run lint` and the application TypeScript check. Confirm that all pass.
- [x] 3.2 Sync the requirement into the main spec. Run `openspec validate --all` and `node scripts/spec-coverage.mjs` and confirm both pass.
