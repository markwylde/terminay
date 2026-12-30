## Context

The stable workflow currently creates a public GitHub release before its build jobs. Its tag doubles as the immutable source reference for downstream jobs. Those jobs already verify and attach the requested asset set and hand update metadata off to the final job.

## Decisions

- Create the Git tag through the authenticated GitHub refs endpoint so downstream checkouts can use it during the draft. Capture HEAD, select only a canonical stable tag, and verify that the selected tag resolves to the captured commit. Resume the newest stable tag when it points at HEAD and it has a draft or no release. A published release, or a tag superseded by a higher Semantic Version, is a no-op. Resolve annotated tags to commits. Find releases by exact tag through the paginated authenticated GitHub release listing, which includes drafts. Reject duplicate matches, prereleases, and API errors.
- Keep verified uploads on the draft. The build lanes and metadata step may replace their known draft attachments after checking that the release is a stable draft. This lets a retry complete partial uploads or use newly built signed binaries whose bytes differ. Use overwrite on workflow artifacts consumed by jobs on rerun. Preserve exact inventories and payload, checksum, signature, and metadata byte verification. The payload inventory check tolerates only the three known metadata names already attached by an interrupted attempt. Verify the final full inventory, including freshly uploaded metadata, and use authenticated downloads to read back all three files. Release notes link to the permanent tag download paths.
- Verify the CLI key before making the release public. Edit the draft notes, attach and read back the metadata, and promote only after verification in the serialized workflow. Before any draft mutation, check the stable draft state and verify that the remote tag is still the newest stable tag and names the built commit. This also protects failed-job reruns, which reuse the original planning outputs. The final edit makes the draft public and latest in a single operation. The npm job now depends on this publication, and image dispatch stays downstream.
- The draft/public transition is the boundary for Desktop updates, daemon archive discovery, and public downloads. Credentials stay limited to the release jobs that own their mutations. The local tag-only release command keeps its existing fallback.

## Trade-offs

- Rebuilding a failed run may replace private draft attachments. Exact-set and byte checks gate the public transition.
- An incomplete release published by older workflow code stays public and immutable under this workflow. The retry path covers drafts and reserved tags.
- If npm publication or image dispatch fails after promotion, rerun failed jobs in the original GitHub Actions run. Its tag and source outputs remain available to those jobs. A fresh dispatch on the already-published tag is a no-op. If a promotion request succeeds remotely but reports an error to the runner, downstream npm publication and image dispatch need operator recovery.
