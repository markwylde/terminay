## Why

An operator whose `terminay daemon install` fails verification is left with the rejected archive on disk, and the next install resumes from it. On the rolling channels (Nightly `main` and Canary `canary`) the asset keeps one name across builds, so an install interrupted before a republish later appends the new build's bytes to the old build's prefix: that run fails its checksum, and the run after that fails with HTTP 416. The operator sees two unexplained failures before an install that should simply have worked. The daemon-cli spec already says a verification failure deletes the download; `daemon install` does not (issue #1075).

## What Changes

- `daemon install` deletes the downloaded archive whenever it completes or fails with an error after the download began: on success, a failed sidecar or signature fetch, a verification failure, or a failed unpack.
- A partial download is resumed only when the CLI recorded a strong entity tag for it when it began, and the resumed request carries that tag in `If-Range`. A server that reports a different build answers with the whole asset, which replaces the partial file. A partial with no recorded strong tag is discarded and the download starts over.
- A `416 Range Not Satisfiable` answer to a resumed request discards the partial file and downloads the asset once more from the start; a second `416`, or one to a request that asked for no range, fails the download.
- A `206` answer is accepted only for a resumed request, with a well-formed `Content-Range` that continues the partial file to the asset's end and no entity tag other than the recorded one; anything else fails the download and discards the partial file.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `daemon-cli`: a new Download cleanup requirement makes the existing Archive verification promise (delete the download) hold however install or upgrade ends; a new Download resume requirement states when a partial archive may be resumed.

## Impact

- `apps/terminay-cli/src/download.ts` — validator recorded beside the partial file, `If-Range` on resume, strict `206` and `416` handling, validator removed with the partial file.
- `apps/terminay-cli/src/http.ts` — `if-range` joins `range` as the only caller-supplied headers forwarded, including across redirects.
- `apps/terminay-cli/src/commands/install.ts` — staging and unpacking discard downloads on both paths, as `daemon upgrade` already does.
- `daemon upgrade` gains the resume rules through the shared download module. The source build's Node runtime download uses the same module but stages in a fresh temporary directory, so it never resumes across runs.
- Tests in `apps/terminay-cli/test/download.test.mjs`, `test/http.test.mjs` and `test/commands.test.mjs`.
- `openspec/specs/daemon-cli/spec.md` is synced in the same pull request; the archive later moves the change without folding specs again.
