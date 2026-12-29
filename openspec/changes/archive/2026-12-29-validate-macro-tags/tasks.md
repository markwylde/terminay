## 1. Reproduction and implementation

- [x] 1.1 Keep the fake-PTY regression asserting `invalid_macro` and zero input. On unchanged code it fails because it records harmless sentinel text and Enter. Record the before and after output in the pull request.
- [x] 1.2 Share syntax checks between validation and rendering and validate type content and both wait durations before the first step. Preserve Eta tags through wait normalization. After arranging earlier valid text and Enter, verify zero input and `invalid_macro` for a later unsupported tag, unsupported tags in both wait types, invalid syntax in skipped branches, and malformed branch structure.
- [x] 1.3 Verify literal equality, brace placeholders, and verbatim fields containing Eta tags and braces. Verify late field substitution against the rendered string limit, and verify valid and invalid field-driven wait durations at scheduling. Cover both modified requirements with `@covers macros` tags.

## 2. Verification

- [x] 2.1 Run the macro service, protocol, and template regression tests, typecheck, lint, and validate OpenSpec and spec coverage.
