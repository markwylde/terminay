## Why

After an image rebuild fails, a stopped bot cannot be started if the next build also fails, although the image it needs is still on the engine. A failed build leaves the image state "failed", and every start builds again for any state other than "current". (Issue #1474.)

## What Changes

- After a failed build, anything that needs the image (start, create, recreate, idle update) uses the engine's image when its fingerprint is the current one.
- A start waiting on a rebuild that fails falls back to that image.
- Using the kept image leaves the build failure shown.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-environment`: "The bot image is built locally" says a start uses a kept image with the current fingerprint after a failed build.

## Impact

`BotEngineService.ensureImage` in `packages/server-core/src/botService/engineService.ts`. No protocol, UI or persistence changes.
