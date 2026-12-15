## MODIFIED Requirements

### Requirement: Generated release notes

Canonical-forge releases SHALL generate AI notes using the shared GitHub generator and prompt before dependency installation, verification suites or platform builds. The configured OPENROUTER_API_KEY SHALL be exercised in that preflight. Missing credentials or generation failures SHALL stop preparation without starting builds. The shared generator SHALL accept a completion only when the provider reports a normal completion (`finish_reason` of `stop`); a reply truncated at the token limit, reported with any other finish reason, or missing its finish reason SHALL count as a generation failure. Successful notes SHALL be saved in the workflow-owned draft and used unchanged at publication, preserving source revision and update-feed information. Blank or missing saved notes SHALL prevent publication.

#### Scenario: AI notes available

- **WHEN** AI generation succeeds during preparation
- **THEN** the draft stores the generated Markdown and publication uses that content without requesting AI generation again

#### Scenario: Credential rejected

- **WHEN** OpenRouter rejects the credential or AI generation otherwise fails
- **THEN** the preparation job fails before dependency installation or platform builds

#### Scenario: Missing notes

- **WHEN** the publisher has no non-empty saved release notes
- **THEN** the release remains a draft

#### Scenario: Truncated completion

- **WHEN** the model returns a reply that stops at the token limit but still contains the required `##` and `###` headings
- **THEN** the generator rejects it as a generation failure and preparation stops before builds, saving no release notes

#### Scenario: Unfinished completion

- **WHEN** the completion reports no finish reason, or one other than `stop`
- **THEN** the generator rejects it as a generation failure

#### Scenario: Finished completion

- **WHEN** the provider reports a normal completion
- **THEN** the generator accepts the reply and generates the release notes from it
