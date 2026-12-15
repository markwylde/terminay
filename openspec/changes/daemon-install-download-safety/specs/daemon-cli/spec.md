## ADDED Requirements

### Requirement: Download cleanup

When `daemon install` or `daemon upgrade` completes, or ends with an error after its download began, the CLI SHALL leave no downloaded archive, partial download or download validator in the install prefix.

#### Scenario: Install fails after downloading

- **WHEN** `daemon install` fails fetching the sidecar or signature, verifying, or unpacking after the archive was downloaded
- **THEN** the install prefix holds no downloaded archive, partial download or download validator afterwards

#### Scenario: Install succeeds

- **WHEN** `daemon install` unpacks a verified archive
- **THEN** the install prefix holds no downloaded archive, partial download or download validator afterwards

### Requirement: Download resume

The CLI SHALL resume a partial download only with the strong entity tag it recorded when that download began, sent in `If-Range`, and SHALL otherwise download the asset from the start. A whole-asset answer SHALL replace the partial file. A `416` answer to a resumed request SHALL restart the download once from the start. A `206` answer SHALL be accepted only when it continues the partial file to the asset's end under the recorded entity tag.

#### Scenario: Same build resumes

- **WHEN** a download interrupted part-way is retried and the asset's entity tag is unchanged
- **THEN** the CLI requests only the remaining bytes with the recorded tag in `If-Range`, and the result matches the published asset

#### Scenario: Rolling asset republished between attempts

- **WHEN** a download of a rolling channel's asset is interrupted and the channel publishes a new build under the same asset name before the retry
- **THEN** the retry yields the new build whole, never the old build's prefix joined to the new build's bytes

#### Scenario: Partial file without a strong entity tag

- **WHEN** a partial file exists but the download that wrote it recorded no entity tag, or only a weak one
- **THEN** the CLI discards it and downloads the asset from the start

#### Scenario: Partial file already complete

- **WHEN** the server answers a resumed request with `416`
- **THEN** the CLI discards the partial file and downloads the whole asset again, and the command does not fail for that reason

#### Scenario: Repeated range failure

- **WHEN** the server answers `416` to a request that asked for no range, or again after the one restart
- **THEN** the download fails and leaves no partial file or validator

#### Scenario: Range answer that does not continue the partial file

- **WHEN** the server answers with `206` to a request that asked for no range, or with a missing or malformed `Content-Range`, a range that does not start at the partial file's end or stops short of the asset's end, or an entity tag other than the recorded one
- **THEN** the download fails and the partial file and validator are discarded

#### Scenario: Resume follows a redirect

- **WHEN** a resumed request to the release host is redirected to the asset host
- **THEN** the redirected request carries the same `Range` and `If-Range` and no `authorization` header
