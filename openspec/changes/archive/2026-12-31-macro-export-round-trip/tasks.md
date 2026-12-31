## 1. Macro bundle validation

- [x] 1.1 Validate decoded macro title, description, and step string sizes in UTF-8 bytes. Verify that both original regression cases pass unchanged after failing on the baseline.
- [x] 1.2 Tag the regression and boundary tests with the Bundle file import requirement. Check each bounded field at 16,384 and 16,385 UTF-8 bytes, multiple steps including escape-heavy text at the limit, whole-bundle refusal, the step structure budget, and existing category and non-macro name limits. Run the import/export suite and verify the existing 4 MiB rejection and structural checks.
- [x] 1.3 Verify the OpenSpec change and requirement coverage with `openspec validate --all` and `node scripts/spec-coverage.mjs`.
