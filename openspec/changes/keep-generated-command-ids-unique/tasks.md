## 1. Reproduction

- [x] 1.1 Run the two in-memory workflow save cases on the unchanged client and record the identity conflict on the second save at both client ID lengths.

## 2. Fix and verification

- [x] 2.1 Reserve space for the generated suffix using the protocol ID limit in the shared command path, then rerun the same cases to verify both saves succeed and appear in the query result.
- [x] 2.2 Add a wire test for short and near-limit IDs through the counter rollover and an exact caller-supplied ID. Tag the regression tests with the connection-scoped command idempotency requirement. Verify with the workflow composition, client-core, and protocol conformance tests, plus lint, type checks, spec coverage, and OpenSpec validation.
