# ADR review

Reviewed on 2026-12-31 for `restore-html-preview-after-tab-switch`.

## In-force decisions

- [ADR-0038](../../../adr/0038-app-views-run-in-a-self-sandboxing-proxy.md) defines the opaque-origin proxy, its single-document rule, and its gesture checks.
- [ADR-0042](../../../adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md) puts HTML file previews in that proxy and requires bounded project reads and a no-network policy.
- [ADR-0049](../../../adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md) defines the folder as a presentation grouping for panels.

Reinitializing a fresh instance of the same preview proxy follows those decisions. This change introduces no durable architectural decision.
