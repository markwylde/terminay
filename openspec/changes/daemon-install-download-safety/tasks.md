## 1. Reproduce

- [x] 1.1 Add `a partial file from an earlier build is not resumed into a republished one` to `apps/terminay-cli/test/download.test.mjs`, interrupting a real download by killing its process; verified failing on unchanged code with a spliced SHA-256.
- [x] 1.2 Add `an archive that fails verification is deleted from disk` to `apps/terminay-cli/test/commands.test.mjs`; verified failing on unchanged code with the `.part` file still in `.downloads`.

## 2. Install cleanup

- [x] 2.1 In `runInstall`, discard downloads in a `catch` (ignoring cleanup errors, rethrowing) and after success, as `daemon upgrade` does. Verified by test 1.2 passing and a test where unpacking fails (manifest that does not match the release) leaves `.downloads` empty.

## 3. Resume rules

- [x] 3.1 Forward `if-range` alongside `range` in `apps/terminay-cli/src/http.ts`; update `http.test.mjs` so only those two caller headers reach the server and both survive a redirect without `authorization`. Verified by that test.
- [x] 3.2 Record a validated strong ETag in `<name>.part.etag` with the crash-safe order of design decision 3; resume only with a valid recorded tag and send it as `If-Range`; discard a partial with no, a weak or an invalid recorded tag. Verified by test 1.1 (now also asserting the retry's `If-Range`), and tests for an untagged partial, a weak tag, and a corrupt validator file each restarting from byte 0.
- [x] 3.3 On `416` to a resumed request, discard the partial and validator and retry once without a range; a second `416` or a `416` to an unranged request fails. Verified by a test where the partial already holds the whole asset and one where the server always answers `416`.
- [x] 3.4 Accept `206` only as design decision 4 describes. Verified by tests for an unsolicited `206`, a missing `Content-Range`, a range starting elsewhere, a short range, and a mismatched `ETag`, each failing with no partial or validator left.
- [x] 3.5 Rework the existing resume tests in `download.test.mjs` to stage partials through a real interrupted download, keep the server-ignores-range test sending `Range` and `If-Range` and replacing the partial, and make `a failed download leaves nothing behind` assert `.downloads` holds nothing. Verified by them passing.

## 4. Spec and checks

- [x] 4.1 Sync this change's `daemon-cli` delta into `openspec/specs/daemon-cli/spec.md` (the archive will skip the spec fold). Tag the tests with `// @covers daemon-cli: Archive verification`, `// @covers daemon-cli: Download cleanup` and `// @covers daemon-cli: Download resume`. Verified by `node scripts/spec-coverage.mjs` passing.
- [x] 4.2 `openspec validate daemon-install-download-safety --strict` and `openspec validate --specs` pass, and `openspec validate --all` reports no failure this change introduced; in `apps/terminay-cli`, `npm run typecheck`, `npm run build`, then `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs` pass; repository lint passes on the touched files.
