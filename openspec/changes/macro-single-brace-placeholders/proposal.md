## Why

A macro or automation that types shell text containing single braces loses
that text when it runs: `echo ${HOME} | awk '{print $1}'` is typed as
`echo $ | awk ''`. The run path treats every `{...}` in a `type` step as a
placeholder, so `${HOME}` and `'{print $1}'` are replaced with nothing. Braces
inside a field value that was inserted by an Eta interpolation or a placeholder
are expanded or deleted the same way. The Macros window preview renders the same
text correctly, so the preview and the run disagree, and `run_macro`, the
automation `runMacro`, and the automation `writeText` action all type the wrong
text.

## What Changes

- A `type` step marks a field with `{{Field}}` only. A single-brace `{...}` is
  literal text and is typed as written.
- A wait duration keeps its single-brace field, such as `{Delay}`, which the
  macros spec already reserves for wait durations.
- Detecting inputs from a `type` step no longer invents an input from a
  single-brace run in the text.
- In a `type` step, a value inserted by a placeholder or an Eta interpolation
  is inserted once and verbatim: it is never scanned again for placeholders or
  Eta tags.
- The server and the Macros window preview apply the same rule, so the preview
  matches what is typed.
- A macro that already used `{Name}` in a `type` step keeps its explicit input,
  so the launch form still asks for `Name`; the run now types `{Name}` literally
  as the preview always showed. No field is deleted behind the user's back.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `macros`: a `type` step reserves single braces for literal text, and every
  substituted field value is inserted verbatim without being re-rendered.

## Impact

- `packages/server-core/src/macroService/normalize.ts`: the placeholder
  patterns, the rendering flow, and step input detection.
- `packages/server-core/src/macroService/runner.ts`: wait-duration rendering.
- `src/macroSettings.ts`: the Macros window preview and the run queue's step
  preview keep step with the server.
- `src/workspace/useMacroRunController.ts`: it previews a `type` step with the
  window's `renderMacroTemplate`, so its queue display changes with the window.
- Tests: `packages/server-core/test/macro-template-redos.test.mjs`,
  `packages/server-core/test/macro-service.test.mjs`,
  `packages/server-core/test/automation-executor.test.mjs`, and
  `scripts/macro-preview.test.mjs`.
- No protocol, persistence, or UI change.
