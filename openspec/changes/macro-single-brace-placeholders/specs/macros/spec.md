## MODIFIED Requirements

### Requirement: Eta template syntax for type steps

Type steps SHALL support Eta templates configured for plain terminal text. Eta tags such as `<% if (message === 'one') { %>...<% } %>` SHALL control output and interpolations such as `<%= message %>` SHALL insert values. Field names SHALL be available as top-level identifiers so a user writes `message` rather than `it.message`. XML escaping SHALL be disabled because macro output is terminal input. `{{Field Name}}` placeholders SHALL also render. A single-brace `{...}` in a type step SHALL be literal text, rendered as written, because single braces are reserved for wait durations. A value inserted by a placeholder or an Eta interpolation SHALL be inserted verbatim and SHALL NOT be scanned again for a placeholder or an Eta tag.

#### Scenario: Interpolating a field

- **WHEN** a type step contains `<%= message %>` and the `message` field has a value
- **THEN** the rendered step contains that value without XML escaping

#### Scenario: Brace placeholder

- **WHEN** a type step contains a `{{Field Name}}` placeholder
- **THEN** the placeholder renders from the matching field value

#### Scenario: Single braces are literal text

- **WHEN** a type step contains `echo ${HOME} | awk '{print $1}'`
- **THEN** the rendered step is that text unchanged, with no brace treated as a placeholder

#### Scenario: An inserted value holds braces

- **WHEN** a field value contains a single brace or a `{{...}}` placeholder
- **THEN** the rendered step contains that value verbatim and does not render it again

#### Scenario: An inserted value holds an Eta tag

- **WHEN** a field value contains text shaped like an Eta tag
- **THEN** the rendered step contains that value verbatim and does not evaluate the tag

### Requirement: Wait step durations in seconds

Wait steps SHALL store user-facing durations in seconds through `durationSeconds`. Runtime execution SHALL render the duration and convert it to milliseconds only when scheduling the delay or inactivity timer. A duration SHALL render a fixed number of seconds, a single-brace field such as `{Delay}`, a `{{Delay}}` placeholder, or an Eta interpolation. Saved `durationMs` values SHALL be normalized to seconds.

#### Scenario: Scheduling a wait

- **WHEN** a wait step with `durationSeconds` is executed
- **THEN** the duration is rendered and converted to milliseconds only at the point of scheduling the delay or inactivity timer

#### Scenario: Normalizing a millisecond duration

- **WHEN** a stored macro carries a `durationMs` wait value
- **THEN** normalization converts it to a `durationSeconds` value

#### Scenario: Field-driven duration

- **WHEN** a wait step's `durationSeconds` is `{Delay}` and the `Delay` field is 2.5
- **THEN** the scheduled delay is 2500 ms

### Requirement: Field detection from steps

The Macros window SHALL detect inputs from the script as it is edited: `{{Field}}` placeholders and common Eta identifiers inside template tags in text, and single-brace fields such as `{Delay}` in wait durations. A macro definition SHALL be normalized under the same brace rule, so a single-brace run in a type step never becomes an input. A detected name that has no input SHALL gain one immediately, with a label derived from the name, the text type, and required set. Inputs SHALL be edited in a labelled table of name, label shown when run, type, default, and required. An input the user has not edited SHALL be removed when the script no longer references it. An input the user has edited SHALL be preserved when the script no longer references it, SHALL be marked as unused, and SHALL be removable by the user. Explicit inputs SHALL be preserved on save even when no step references them.

#### Scenario: Syncing fields from steps

- **WHEN** the user types `{{Name}}` and an Eta identifier into the script
- **THEN** an input for each appears in the inputs table without any further action

#### Scenario: Wait duration field

- **WHEN** a wait token's duration is set to a single-brace field such as `{Delay}`
- **THEN** an input for that duration appears

#### Scenario: Single braces in typed text are not inputs

- **WHEN** a type step holds shell text such as `echo ${HOME} | awk '{print $1}'`
- **THEN** no input is created for `HOME` or `print $1`

#### Scenario: Untouched input no longer referenced

- **WHEN** the user deletes the only reference to an input they have not edited
- **THEN** the input is removed

#### Scenario: Edited input no longer referenced

- **WHEN** the user deletes the only reference to an input whose label they changed
- **THEN** the input remains, marked as unused, until the user removes it

#### Scenario: Explicit field not referenced by any step

- **WHEN** a macro with an explicitly defined field that no step references is saved
- **THEN** that field is preserved
