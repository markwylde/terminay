## Why

Desktop renders the text of an MDX document but fails to display imported images and other supported assets. The renderer creates file-origin object URLs that the opaque preview frame cannot load.

## What Changes

- Make server-authorized local images, media and fonts load in Desktop's Document live preview and file viewer Preview.
- Use the same resource handoff on Desktop and web while preserving the iframe sandbox and its existing CSP.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mdx-browser-runtime` gains an explicit requirement for loading authorized asset imports and describes the in-memory preview interface.

## Impact

The shared MDX renderer and its two entry points use the same resource-loading path. Compiler, server-side authorization, network protocol and presentation layout stay as they are.
