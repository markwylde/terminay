## Context

`main` is mirrored from the private canonical forge to a public GitHub
repository. `scripts/task20-ci-security.test.mjs` and
`scripts/release-config.test.mjs` already hold most `.github/` release
invariants; the `.gitea/` release workflow, the macOS entitlement set, the
agreement between the two update-feed declarations and the reach of the signing
key are held by nothing.

## Goals / Non-Goals

**Goals:** describe what ships, with citations; make the checklist actionable;
check configuration without running a release or reading a secret.

**Non-goals:** closing any gap the trace finds, changing workflows, product code
or trust roots, or claiming anything only an operator can observe.

## Decisions

- **Two documents under `docs/security/`**: the trust model and the release
  integrity trace with its checklist. They state design and operator steps.
- **Gaps stay private.** Findings, the evidence matrix and the review scope are
  posted on the pull request, never committed. The alternative, a file in the
  repository, would be mirrored publicly.
- **Checks read text files only** and live in one new test file in
  `test:release-config`, which CI already runs. No workflow job is added.
- **Accepted ADRs are not edited.** Differences between ADRs and shipped code
  are recorded in the overview. Superseding them would be a new decision, which
  this assurance work does not take.
- **`docs/security/` counts as code for CI**, so an edit that breaks a cited
  path is caught. The alternative, adding the test to the specification-checks
  job, changes a workflow job and its runtime budget.
- **A new `release-assurance` capability** holds the checks. The alternative,
  spreading them over `forge-release-distribution` and the settings spec, mixes
  product behaviour with properties of the repository.

## Boundaries

No runtime boundary changes. The work describes, and adds checks on, three: the
private canonical forge to public mirror disclosure boundary, custody of the
release signing key, and the packaging to update-feed trust boundary.

## Risks / Trade-offs

- Documents drift → cited paths are checked; behaviour claims are not, so the
  checklist asks for a re-read when a cited area changes.
- Workflow checks parse the YAML, the others match text → they fail closed
  when the shape changes.
