## 1. Reproduction

- [x] 1.1 Extend the Desktop Docker E2E test with local resource imports and verify the original renderer fails to decode the image. Record the before command and result in the PR.

## 2. Implementation

- [x] 2.1 Share the bounded resource loader between Preview and Document live preview. Verify the tests still dispose late and failed server runtimes and return the original bytes and MIME types.
- [x] 2.2 Deliver the preloaded resources once to the identified sandbox bootstrap and resolve placeholders there. Verify window source, runtime ID, missing and stale tokens, one-time delivery and teardown, and compare the resulting iframe sandbox and CSP with the original.

## 3. Verification

- [x] 3.1 Run the same Docker E2E test after the fix and verify the image, media, font and stylesheet load in both Desktop preview entry points. Keep the behavioral coverage tags and inline screenshots for the PR.
- [x] 3.2 Exercise the same local imports in a real browser using the shared web host. Verify the component accepts resource data without a filesystem path.
- [x] 3.3 Run lint, TypeScript checking, the affected MDX tests and OpenSpec validation. Review the resulting changes and confirm that the compiler, project authority and iframe policies remain intact.
