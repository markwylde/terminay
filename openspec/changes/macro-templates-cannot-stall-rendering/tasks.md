## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/macro-template-redos.test.mjs`, which renders adversarial templates (an unterminated `'`/`"` literal with 60 backslashes, an unclosed `<%` and an unclosed `{` followed by 16,000 spaces) in a worker terminated after 1 s; verified by running it on the unchanged build and seeing the adversarial cases fail on the deadline.
- [x] 1.2 Add the same adversarial cases for the Macros window copy to `scripts/macro-preview.test.mjs`; verified by running it on the unchanged code and seeing them fail on the deadline.

## 2. Fix the server

- [x] 2.1 Make the condition literal alternatives in `evaluateSafeEtaCondition` disjoint (`'(?:\\[\s\S]|[^'\\])*'`, double-quoted likewise); verified by the literal cases in 1.1 passing and a test that `'a\'` is rejected as an unsupported condition.
- [x] 2.2 Replace the tag regex with `<%([\s\S]*?)%>` plus a helper that trims whitespace-control and output markers; verified by the unclosed-tag case in 1.1 and marker-equivalence tests passing.
- [x] 2.3 Replace `PLACEHOLDER_PATTERN` with `{{([^{}]*)}}|{([^{}]*)}` and trim names in code, leaving empty braces as written; verified by the unclosed-brace case in 1.1 and `test/macro-service.test.mjs` passing.

## 3. Fix the Macros window copy

- [x] 3.1 Apply the same three changes to `src/macroSettings.ts`; verified by 1.2 passing and the existing preview tests in `scripts/macro-preview.test.mjs` passing.
- [x] 3.2 Make the template-literal pattern in `stripJavaScriptLiterals` disjoint; verified by the `${}`-repeated case in 1.2 passing and template-literal names still being ignored.
- [x] 3.3 Add `scripts/macro-preview.test.mjs` to `npm run smoke`; verified by `grep macro-preview package.json` showing it in the smoke script.

## 4. Check

- [x] 4.1 Run server-core's full bounded test suite, `npm run lint` and `npm run typecheck`; verified by all passing.
- [x] 4.2 Run `openspec validate --all`; verified by this change validating and every remaining failure being in another change (13, including `add-terminay-bots`) that fails identically without this change.
- [ ] 4.3 After the pull request merges, archive the change so its delta folds into `openspec/specs/macros/spec.md`; verified by `openspec validate --all --archived` passing.
