## Why

Someone who uninstalls an extension can later install an unrelated package that reads the old extension's data and secrets. Uninstall keeps an extension's data folder and secret references under its id, but forgets which package held the id. Any other package declaring that id is accepted and receives them. An installed package can also publish a new version declaring a different id, leaving one package with two records (#1655).

## What Changes

- The registry keeps, for every removed extension, the package name and source (public npmjs, uploaded file or release built-in) that held its id.
- A package that does not match that claim is refused before any of its code runs.
- A new version of an installed package declaring a different id is refused before any of its code runs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform`: retained extension ids belong to the package that held them; an installed package keeps its id.

## Impact

`packages/server-core/src/extensions/installer.ts` and `installerTypes.ts`. The registry file gains an optional `retained` map; `schemaVersion` stays 1. No protocol change. Release built-ins are never refused; retiring one records its claim.
