## Context

Both hosts install a fresh content service on a committed project root change and remove the service on project close. The shared adapter authorizes each request against the active context. Its project line index is cached by project ID and captures the service from its first request.

## Goals

Use the same filesystem authority for ranged text metadata and lines as for other project file reads. Reuse bounded indexing state across requests to the same service.

## Decisions

- Select the line index only after resolving and authorizing the request's content service. Key the project index by that service in a weak map. After the host replaces or removes the service, the cache can collect it when outstanding references are gone.
- Keep the separate weak map for folder and grant indexes. The server's existing per-request scope checks still determine which service is used.
- Keep invalidation in the shared adapter. Explicit eviction hooks in both hosts would duplicate the content service lifecycle.
- Verify that successive metadata requests to the same service advance a large file's index and that a reopened project uses its current service even when its project ID is reused.

## Risks / Trade-offs

The first request to a replacement service builds a fresh index. A request already using the previous service can finish against it. Requests resolved after the root update use the replacement service.
