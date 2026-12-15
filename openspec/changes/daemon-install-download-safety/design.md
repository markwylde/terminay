## Context

`downloadAsset` (`apps/terminay-cli/src/download.ts`) streams a release archive to `<prefix>/.downloads/<name>.part`. A download that throws inside the function deletes its partial file; one killed mid-stream leaves it, and the next call resumes with `Range: bytes=<size>-` alone. Release assets on the rolling channels (Nightly `main`, Canary `canary`) keep one name across builds, so the server serves the new build's tail. `daemon install` calls `discardDownloads` only after `installArchive` succeeds, so a verification failure also leaves the whole rejected archive in place, and the next attempt asks for a range past its end and gets `416`.

`daemon upgrade` already discards downloads on failure (`upgrade.ts`). The source build fetches its pinned Node runtime through the same `downloadAsset`, but into a fresh `mkdtemp` directory, so it never finds a partial file to resume.

Boundaries crossed:
- **Outbound header allowlist** (`http.ts`, the "GitHub token goes only to GitHub" requirement). `if-range` joins `range` as a forwarded caller header. It is a server-issued tag, not a credential, and the token rule is untouched: redirected hops still carry no `authorization`.
- **Untrusted server data persisted to disk and replayed.** An `ETag` from the asset server is written under the install prefix and later sent as a header. It is validated as a strong entity tag (bounded length, `"` + `etagc` + `"`) on write and again on read, so a corrupt or hostile value cannot inject header characters; an invalid one discards the partial.

## Goals / Non-Goals

**Goals:**
- A failed `daemon install` leaves no archive behind, as the spec already requires.
- A partial file is never spliced onto bytes from a different build, even across a crash at any point.
- A stale or complete partial file never costs the operator a failed run.

**Non-Goals:**
- Changing verification itself, or what upgrade does on failure.
- Resuming against servers that offer no strong entity tag; they restart, which costs bandwidth, not correctness.
- Resuming source-build runtime downloads across runs.

## Decisions

1. **Discard on both paths in `runInstall`, as `daemon upgrade` does.** Staging and `installArchive` run in a `try`; the `catch` discards downloads (ignoring a cleanup error so the operator sees the real failure) and rethrows; the success path discards and lets a cleanup error surface. Alternative: discard in `verifyArchive` on failure — rejected, because sidecar fetch and unpack failures would still leave it.

2. **Record the strong ETag beside the partial file and resume with `If-Range`.** The validator lives at `<name>.part.etag` (mode `0600`). On a call with a partial and a valid recorded tag, the request carries `Range: bytes=<size>-` and `If-Range: <tag>`; RFC 9110 has the server ignore the range when the tag no longer matches and send the whole asset. A partial without a valid recorded tag is discarded with its validator before any request. Alternatives: drop resume for rolling channels only — rejected, because `downloadAsset` does not know the channel and a tagged asset can be re-uploaded; `Last-Modified` — rejected, a date is a weak validator.

3. **Crash-safe ordering on a whole-asset (`200`) answer.** Remove the old validator first, then truncate the partial (open for write), then write the new strong tag if there is one, then stream the body. At every crash point the disk holds either no validator, or a validator that matches the bytes in the partial. A `200` with no or a weak tag therefore leaves no validator, and an interruption is followed by a fresh start.

4. **Strict `206`.** Accepted only for a request that sent `Range`. `Content-Range` must parse as `bytes <start>-<end>/<total>` with `start` equal to the partial size and `end + 1 === total`; any `ETag` on the answer must equal the recorded tag; after streaming, the file size must equal `total`. Anything else fails the download, and the existing `catch` removes the partial and validator.

5. **Retry once from scratch on `416` to a resumed request.** The partial and validator are removed and one request without a range is made. A `416` to a request without a range is an ordinary failure.

6. **Validator removed wherever the partial is.** Every discard path in `downloadAsset` (error, `416`, invalid tag) removes both files; `discardDownloads` removes the directory that holds them.

7. **Bytes are capped while they stream, and the socket is watched from the first answer.** A counting transform stops a body at its declared length (or at the 512 MiB limit when none is declared), so a chunked or lying answer cannot fill the disk before the size check. An `error` listener is attached as soon as the answer arrives, so a socket that fails while the validator is being written rejects the download and its cleanup runs, instead of crashing the process past it.

## Risks / Trade-offs

- [A server sends a strong ETag that changes for identical bytes, e.g. per CDN node] → the retry downloads the whole asset; correct, just slower.
- [The validator file is deleted by hand while the partial stays] → the partial has no validator and is discarded.
- [A proxy honours `Range` but ignores `If-Range` and strips the `ETag`] → the bytes could be spliced; the checksum and signature check still refuses the archive and the install now deletes it, so the next run starts clean.
