## Why

An intermittent desktop-gate failure blocks verified changes from reaching users. In main run 36954, EffectCraft drew its first frame, but the X window search expired and the real-container ownership suites never ran.

## What Changes

- Wait for the window manager, then verify Chromium before starting the creative applications on the same desktop. Keep Chromium present during the creative checks.
- Discover window-manager clients, verify the launched creative process owns the selected viewable client, and check that its drawable has painted content.
- Keep a finite startup budget and report whether the process exited, the client was missing or unpainted, or the X probe was unresponsive.
- Check all 13 pinned creative apps with the default software graphics stack, and retain the Chromium, desktop-control and MCP ownership checks.

## Capabilities

The existing `bot-desktop` and `pull-request-ci` contracts continue to apply. This change is confined to how CI exercises them.

## Impact

The real-container desktop test and its Python test helpers. The bot image, application pins, and production sandbox configuration are outside the change.
