## 1. Reproduction

- [x] 1.1 Add an embedded-server test that edits a byte and reads back exact bytes. Run it against the original gateway and record the binary-save refusal.

## 2. Implementation

- [x] 2.1 Send HEX draft bytes in the existing file edit command body. Verify the client keeps the bytes out of the header and refuses binary edits on a text-only transport.
- [x] 2.2 Save through the gateway with pinned session revisions and the expected disk state. Run the original regression and verify that a stale disk base preserves the external change and a peer's newer draft survives a failed save.
- [x] 2.3 Use the exact encoded text draft for HEX offsets and edits. Exercise saving from the HEX panel and editing after a UTF-8 BOM through Docker Electron tests.

## 3. Verification

- [x] 3.1 Run the focused file viewer, revision, and encoding tests. Validate OpenSpec and requirement coverage.
