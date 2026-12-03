## Context

The server renders macro and automation templates with a small data-only Eta interpreter in `packages/server-core/src/macroService/normalize.ts`. The Macros window has a matching copy in `src/macroSettings.ts`, used for the live preview and for detecting inputs. Both use three regexes, and each has pieces that can match the same characters:

- **Condition literal:** `'(?:\\.|[^'])*'`. A backslash matches both alternatives, so an unterminated literal is exponential (issue #732).
- **Tag:** `<%[-_]?\s*([~=]?)([\s\S]*?)\s*[-_]?%>`. With no closing `%>`, the leading `\s*`, the lazy body and the trailing `\s*` share every whitespace character, so the regex is cubic.
- **Placeholder:** `{{\s*([^{}]+?)\s*}}|{\s*([^{}]+?)\s*}`. This is cubic the same way when a `{` is not closed.

These regexes run synchronously:
- On the server's event loop, for every macro type step, normalisation, preview and automation write-text step.
- On the renderer's UI thread, as the user types.

**Boundaries crossed:**
- Template text is caller-supplied data processed inside the server process, which the trust-boundary model (ADR-0011) treats as untrusted. The data-only subset already keeps templates from being a code-execution boundary. This change keeps them from being a denial-of-service one.
- The renderer copy runs in the untrusted UI. Fixing it protects the user's own window rather than a privilege boundary.

## Goals / Non-Goals

**Goals:**
- Every template regex runs in linear time: each character has exactly one way to be matched.
- Every well-formed template renders exactly as before, with the same tag contents, markers, placeholder names and literal values.
- The server and renderer copies stay in step.

**Non-Goals:**
- Changing what the subset supports or how a matched literal is unescaped. Only `\'` and `\"` are unescaped, as today.
- Merging the two copies into one shared module. Worth doing, but it is a packaging change outside this fix.

## Decisions

- **Disjoint literal alternatives:** `'(?:\\[\s\S]|[^'\\])*'` and the double-quoted form.
  - `[\s\S]` rather than `.` keeps a backslash-newline pair inside a literal accepted, as it was before. Under the `u` flag, `.` excludes newline.
  - Alternatives considered:
    - A length cap on conditions: still exponential below the cap, and an arbitrary limit.
    - A hand-written tokenizer: more code for the same result.
- **A backslash always starts an escape pair.** The old regex could backtrack a `\` into `[^']`, so it accepted `'a\'` (read as `a\`) and `'a\\'b'` (a quote after an even run of backslashes, read as `a\\'b`). Both are now rejected with the existing unsupported-condition error. Differential fuzzing over 200k literals found no other difference: no rejected literal becomes accepted, and no accepted literal changes value. This follows from the decision above, not from JavaScript semantics. The subset unescapes only `\'` and `\"`, so `'a\\'` is still the two-character string `a\\`.
- **Tag regex `<%([\s\S]*?)%>`, with trimming in code.** A helper parses the inner text:
  - It strips one leading `-` or `_`, then leading whitespace, then reads an optional `=`/`~` marker.
  - From the end, it strips one trailing `-` or `_` if present, then trailing whitespace.
  - This reproduces exactly what the old regex captured, because its lazy body stopped at the first position where `\s*[-_]?%>` matched: the longest suffix of that shape.
  - Its only remaining super-linear case is many unclosed `<%` in a row, which is quadratic. That is about 13 ms at the 16 KiB limit, which is acceptable.
- **Placeholder regexes `{{([^{}]*)}}` and `{([^{}]*)}`, with trimming in code.**
  - An empty capture leaves the text as written. The old `+?` refused to match `{}` and `{{}}`, so they are kept literally as before.
  - A whitespace-only capture renders as an empty value, also as before.
  - Linear because each match attempt stops at the next brace.
- **The Macros window's literal stripper is linear too.** Input detection removes JavaScript literals from a tag before looking for names. Its template-literal pattern `` `(?:\\[\s\S]|\$\{[\s\S]*?\}|[^\\`])*` `` let `$` match two alternatives, so `${}` repeated 22 times took 5.8 s. It becomes `` `(?:\\[\s\S]|\$\{[^}]*\}|\$(?!\{)|[^\\`$])*` ``. A `${` that cannot be completed as `${…}` followed by a closing backtick no longer counts as part of a template literal. This only affects which names the window suggests as inputs.
- **Bounded, not strictly linear.** No pattern can backtrack catastrophically any more. Some worst cases are still quadratic, and the spec promises a bound at the string limit rather than strict linearity:
  - The Macros window's literal stripper rescans from each opening quote or backtick. Repeated `'\` takes about 90 ms at 16 KiB.
  - Many unclosed `<%` in a row take about 26 ms.
  - Replacing the stripper with a single left-to-right scanner would remove these, but it is left for later because these cases are already well under a second.
- **Tests use a worker with a deadline.** A catastrophic regex blocks the thread it runs on, so an in-thread timing assertion would hang rather than fail.
  - The server tests render in a `worker_threads` worker and terminate it after 1 s. The test also fails if the worker exits without reporting.
  - The renderer copy is covered the same way in `scripts/macro-preview.test.mjs`. That file is added to `npm run smoke` so CI runs it.

## Risks / Trade-offs

- [A saved macro relies on `'...\'` meaning a trailing backslash] → Such a literal was never meaningful under the subset's own escaping. The error is explicit and raised before any PTY write.
- [The hand-written tag trimming differs subtly from the old regex] → Equivalence tests cover the markers: `<%-`, `-%>`, `<%_`, `_%>`, `<%=`, `<%~`, and whitespace on both sides. A differential fuzz of old against new found 0 differences over 300k inputs each for tags and placeholders, and 100k random templates end to end. The existing macro, automation and preview suites pass unchanged.
- [Worker timing is flaky on slow CI] → The fixed regexes handle a 16 KiB adversarial template in about a millisecond, so a 1 s deadline leaves a margin of over 100×.
