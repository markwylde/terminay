## 1. Stable tag and draft

- [x] 1.1 Create or resume a stable draft and return a verified same-source tag. Run the original mocked GitHub repro and test a reserved tag, an existing draft, a published release, a superseded tag, duplicate drafts, Semantic Version ordering, API failure, and the local tag-only fallback.

## 2. Verified publication and retries

- [x] 2.1 Guard attachment retries with the draft state and preserve the exact allowed asset inventory. Test that partial attachment retries are accepted and unexpected assets fail verification and public or prerelease releases reject writes.
- [x] 2.2 Promote only after notes and attached metadata pass verification, keep npm and image publication downstream, and test that metadata read-back, the embedded-key check, the final inventory, and the remote tag and draft guards gate promotion.

## 3. Verification

- [x] 3.1 Tag the contract tests with the stable publication requirement, sync that requirement to the main spec, and run the release contracts, OpenSpec validation, and spec coverage.
