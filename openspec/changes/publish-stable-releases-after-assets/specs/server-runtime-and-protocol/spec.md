## ADDED Requirements

### Requirement: Stable release publication waits for verified assets

A stable GitHub release SHALL stay a draft while the workflow attaches and verifies the exact Desktop and standalone server asset set. The workflow SHALL attach the three stable update metadata files after the release notes and verify their attached bytes and the embedded CLI signing key before publishing the release as latest. npm publication of the matching CLI SHALL wait until the GitHub release and both standalone archives are public.

#### Scenario: Build or verification is in progress or fails

- **WHEN** a stable release has missing, invalid, or unverified assets
- **THEN** the release remains a draft and consumers continue to resolve the previous latest release

#### Scenario: Verification succeeds

- **WHEN** the notes, signed standalone archives, Desktop payloads, attached metadata, and embedded CLI signing key pass the release checks
- **THEN** the workflow publishes that stable release as latest with all downloads available
- **AND** the matching npm CLI can publish

#### Scenario: Retry an unfinished release on the same commit

- **WHEN** the workflow runs again on the source commit of the newest stable tag and its release is missing or still a draft
- **THEN** the workflow uses that same tag and source commit and can finish a partial upload

#### Scenario: Retry a published or superseded stable release

- **WHEN** the workflow runs again on the source commit of a published stable release or a stable tag superseded by a newer stable tag
- **THEN** it does not republish that version or change its assets
