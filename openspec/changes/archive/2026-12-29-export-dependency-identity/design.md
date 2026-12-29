## Context

The source snapshot translates an automation's local dependency ID into a named reference. Export currently indexes dependencies by kind and folded name, so the last item with a given key wins. Import accepts the resulting bundle because the reference points to one item in the file.

## Goals

- Keep the renderer's portable bundle consistent with the automation the user selected.
- Give the user a source name to resolve when an export is ambiguous.

## Decisions

Index all source items by the same key the matrix and copy plan use. When traversing a selected item's dependencies, reject any named item reference that has multiple candidates in its kind. Unrelated duplicates do not take part in dependency resolution. Built-in shell profiles continue to bind by name on the destination.

Raise a bundle error from dependency collection. The export handler already reports the error before it invokes the Desktop save bridge, so the privileged save boundary stays intact.

The renderer could retain each reference's original local ID alongside the named reference in memory. It would still have to refuse a selection that needs two different items with one portable key. Refusing duplicates uses the portable identity already shared by the source matrix and bundles, and covers custom profiles reported by any source server.

The existing plain-text confirmation precedes dependency collection. The Desktop file picker only opens after collection succeeds. A duplicate halts the whole selection, including independent items. The notice uses the labels "macro" and "shell profile" and tells the user that more than one source item has the named key.

## Scope

This change addresses multiple source matches during file export. Missing dependency handling, the server-copy plan, and the confirmation and notice components are outside its scope.

## Risks / Trade-offs

An export with an ambiguous dependency requires the user to give the source items distinct names or deselect the dependent item and export the rest. The error identifies the referring item and dependency so the user can do either.
