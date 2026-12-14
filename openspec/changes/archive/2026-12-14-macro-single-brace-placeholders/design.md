## Context

The server renders macro and automation templates with a small data-only Eta
subset in `packages/server-core/src/macroService/normalize.ts`. The Macros window
carries a matching copy in `src/macroSettings.ts` for its live preview and input
detection.

The server renders a `type` step by running the Eta subset first and then
replacing a combined `{{Field}}|{Field}` pattern over the result. The combined
pattern is also used for wait durations, through the same function. This is
wrong in two ways:

- A single-brace run in typed text is treated as a placeholder, so
  `echo ${HOME} | awk '{print $1}'` renders as `echo $ | awk ''`.
- The replacement runs over the Eta output, so braces inside a value that an Eta
  interpolation or a placeholder inserted are expanded or deleted too.

The Macros window preview renders only `{{Field}}` and never cancelled a
single-brace run in text, so the preview and the run disagree. Wait durations,
which the macros spec reserves single braces for, must keep working.

Boundaries this crosses: template text is caller-supplied data inside the server
process (ADR-0011); a `type` step renders and writes on the server that owns the
target terminal, so a wrong rendering types wrong bytes into a real session
(ADR-0017); the rendered output is terminal input and not a secret (ADR-0057).

## Goals / Non-Goals

**Goals:**

- Only `{{Field}}` marks a placeholder in a `type` step; a single-brace `{...}`
  in typed text is literal.
- A wait duration keeps its single-brace field, such as `{Delay}`.
- In a `type` step, every value inserted by a placeholder or an Eta
  interpolation is inserted once, verbatim, and is never scanned again.
- The server and the Macros window preview apply the same rule.

**Non-Goals:**

- Changing what the data-only Eta subset supports, its markers, or how a matched
  literal is unescaped.
- Adding server-side detection of Eta identifiers as inputs. The Macros window
  already detects them; the server's gap is a separate concern.
- Merging the server and window copies into one module (a packaging change).
- Changing wait-duration units, limits or persistence.

## Decisions

- **Split the placeholder patterns.** One pattern matches `{{...}}`, a second
  matches `{...}`. Type rendering uses the `{{...}}` pattern only; duration
  rendering uses both. Rationale: the spec reserves single braces for wait
  durations, and the window already splits them. Alternative considered: keep
  the combined pattern and skip the single-brace group while rendering a type
  step. That has the same output but leaves one combined pattern that the next
  caller can misuse the same way; splitting makes the two roles explicit.
- **Substitute placeholders during the Eta traversal, on literal segments
  only.** `renderSafeEtaTemplate` gains a literal renderer; `renderMacroTemplate`
  passes a `{{...}}` substitution for the text between Eta tags, while the value
  a tag produces is appended verbatim. Rationale: no inserted value is ever
  rescanned, so a `type` step's output is the template with its placeholders
  resolved exactly once. Alternatives considered:
  - Resolve placeholders over the whole template first, then run Eta. This
    matches the issue's phrase "substitute placeholders before Eta values are
    inserted", but it would evaluate Eta tags that arrived inside a placeholder
    value. A field value must stay data, not template; the window does not do
    this; rejected.
  - Resolve placeholders over the Eta output with a placeholder marker that
    insertion cannot forge. More moving parts for the same result; rejected.
- **Wait durations render through `renderMacroDuration`.** It runs the same
  double-brace-and-Eta pass, then a single-brace pass over the result, mirroring
  the window's `renderMacroDurationMs`. The single-brace pass skips a match that
  touches another brace, exactly as the window's `isSingleBracePlaceholderMatch`
  does, so a duration like `{{a}` reads the same in both copies. A duration can
  therefore be `3`, `{Delay}`, `{{Delay}}` or `<%= delay %>`. The single-brace
  pass reads the already-rendered output, exactly as the window's does; a
  duration settles to a number, so the verbatim rule, which the spec scopes to
  `type` steps, is not needed here.
- **Step input detection mirrors rendering.** A `type` step contributes inputs
  from `{{...}}` only; a wait step contributes inputs from `{{...}}` and `{...}`.
  Rationale: the window's `extractStepPlaceholders` already does exactly this,
  and the server currently invents an input named `print $1` from shell text and
  an input named `%>y<%` from an Eta conditional's braces.
- **The window copy gets the same single-pass change.** Its type-step rendering
  is already `{{...}}`-only, so the only effect is that a field value is no
  longer rescanned for `{{...}}`. This keeps the preview and the run in step.

## Risks / Trade-offs

- [A saved macro relied on `{Name}` in a `type` step rendering as a field] → the
  spec reserves single braces for wait durations, and the Macros window never
  rendered them in text, so the run now matches the preview. Fields declared
  explicitly, and all `{{...}}` fields, are unchanged.
- [A saved macro whose `type` step used `{Name}` already has a persisted `Name`
  field, and explicit inputs are preserved] → the parameter modal still asks for
  `Name`, and the run now types `{Name}` literally, which is what the window
  always showed. The field stays on the definition, marked unused once the user
  edits the script, and remains removable; nothing is deleted behind the user's
  back. This is the visible consequence of the fix and is called out in the
  pull request.
- [A duration that used Eta stops working] → `renderMacroDuration` keeps the Eta
  pass and is covered by a duration test.
- [The server and the window drift again] → both copies are covered by the same
  cases, so a divergence fails a test on one side.

## Migration Plan

No protocol, persistence or UI change. The server and the window ship together,
so no ordering constraint. Rollback is a revert.

## Open Questions

- Should the server detect Eta identifiers as inputs the way the window does?
  This change leaves that as-is; it is a separate concern from braces.
