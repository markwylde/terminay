# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: `export-dependency-identity`

## In-Force ADR Context Reviewed

- [ADR-0111](../../../adr/0111-cross-server-copy-is-client-mediated-through-each-servers-own-client.md) defines ID-free bundles with named references and keeps cross-server copy in the client.

## Repository-Level ADRs Created

No durable architectural decision is needed. The export guard applies the existing portable item identity at dependency collection.
