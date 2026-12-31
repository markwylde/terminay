# server-import-export Specification

## Purpose
Define the Import & Export category of Desktop Settings: the matrix of items across attached servers and how items are compared, filtered and copied.

## Requirements

### Requirement: Import & Export is a Desktop Settings category

Settings SHALL have an **Import & export** category in its Connections group,
offered only when the host kind is Desktop. The Terminay application menu SHALL
carry **Import & export** directly below **Settings**, and the Command bar
SHALL offer **Show import & export**. Both SHALL open or focus the Settings window at
that category. Browser hosts SHALL NOT show the category, the menu item, or the
command.

#### Scenario: Opening from the application menu

- **WHEN** a Desktop user chooses Terminay, **Import & export**
- **THEN** the Settings window opens or is focused with the Import & export category selected

#### Scenario: Browser host

- **WHEN** Settings renders on a browser host
- **THEN** it has no Import & export category and the Command bar offers no **Show import & export** command

### Requirement: Sync matrix of items across attached servers

The category SHALL show a matrix with one column per attached connection, in
the window's connection order, and one row per item key, grouped by kind. The
kinds SHALL be macros, workflow templates, custom shell profiles, automations,
and portable settings categories. Each cell SHALL give its state relative to
the source as both a glyph and words, never by colour alone. The compared
states are **same**, **differs**, **missing**, **duplicate name**, **not
supported**, **not permitted**, and **not ready**.

#### Scenario: Item present on two of three servers

- **WHEN** Local is the source and a macro named "Deploy staging" exists unchanged on Local and vms but not on build-box
- **THEN** its row shows **On Local** under Local, **same** under vms and **missing** under build-box

#### Scenario: Same name, different content

- **WHEN** a workflow template named "Count" has four steps on the source and three on vms
- **THEN** the vms cell for "Count" shows **differs**

### Requirement: Items are matched by name and compared by portable content

An item's key SHALL be its kind and its name, trimmed and compared without
case. A settings category's name SHALL be its category id. Server-assigned ids
SHALL never identify an item across servers. Two copies SHALL be the same when
their portable content is equal. That comparison SHALL keep case. It SHALL
exclude ids, revisions, server-maintained fields, step and field ids, and an
automation's enabled state.

#### Scenario: Server-assigned ids differ

- **WHEN** the source and another server hold identical macros under different ids
- **THEN** they share one row and the other server's cell shows **same**

#### Scenario: Content differs only in case

- **WHEN** two macros named "deploy" and "Deploy" type `make Build` and `make build`
- **THEN** they share one row and the cell shows **differs**

#### Scenario: Automation enabled on one server only

- **WHEN** an automation is enabled on the source and is an otherwise identical disabled copy on the target
- **THEN** the cell shows **same**

### Requirement: Column states for unavailable, unsupported, and denied data

A connection that is not ready SHALL show its state in its column header, and
its cells SHALL show **not ready**. A server that does not offer a kind's
operations SHALL show **not supported** for that kind's rows. A server that
refuses to read or write a kind for this device SHALL show **not permitted**
for those rows. A column SHALL NOT be a source or a target for rows it shows as
**not ready**, **not supported**, or **not permitted**. Where the host can
attach connections, a remembered server that this window has not attached
SHALL have a column marked **Not attached**, whose cells show **not ready**,
and that column SHALL offer **Attach**, which attaches the server to the window
as the connection menu's **Attach** does.

#### Scenario: Remembered server not attached

- **WHEN** the user has paired build-box but this window has not attached it
- **THEN** a build-box column shows **Not attached** with an **Attach** action, and after attaching it fills with build-box's items

#### Scenario: Connection offline

- **WHEN** an attached connection is unreachable
- **THEN** its column header reports that state, its cells show **not ready**, and it cannot be ticked as a target

#### Scenario: Older server without workflow templates

- **WHEN** an attached server does not offer workflow template operations
- **THEN** that column shows **not supported** on every workflow-template row

### Requirement: Duplicate names on one server

When one server holds more than one item with the same key, that cell SHALL
show **duplicate name** with the count. That column SHALL NOT be the source for
that row. A write to such a target SHALL require the user to pick which one item
**Replace** replaces.

#### Scenario: Duplicate on the source

- **WHEN** the source holds two macros named "Build"
- **THEN** the "Build" row shows **duplicate name** under the source and cannot be selected

#### Scenario: Duplicate on a target

- **WHEN** the user copies "Build" to a target holding two items named "Build" and chooses Replace
- **THEN** review asks which of the two to replace before Apply is available

### Requirement: Filtering the matrix

The matrix SHALL offer a filter chip for each kind with its row count, a text
filter that matches item names as they are shown, and an **Only differences**
toggle. The toggle SHALL hide rows that are **same** in every ready column.
Filtering SHALL NOT clear rows already selected.

#### Scenario: Only differences

- **WHEN** the user turns on **Only differences**
- **THEN** rows that are **same** in every ready column are hidden and selected rows stay selected

#### Scenario: Filtering by a shown name

- **WHEN** the matrix lists the Shortcuts category and the user types "shortcuts" in the text filter
- **THEN** the Shortcuts row is shown

### Requirement: Choosing source, targets, and rows

The user SHALL choose exactly one source column, and SHALL tick one or more
target columns other than the source. The source SHALL default to the server
that owns the active project tab, and to the primary connection when no project
tab is active. A row SHALL be selectable only when its source cell holds exactly
one item. Changing the source SHALL clear the row selection. The matrix SHALL
summarise how many items will go from which source to which targets, and SHALL
offer **Review** only when at least one row and one target are chosen.

#### Scenario: Default source

- **WHEN** the category opens while a project on vms is active
- **THEN** the vms column is the source

#### Scenario: No active project

- **WHEN** the category opens with no project tab active
- **THEN** the primary connection's column is the source

#### Scenario: Row missing on source

- **WHEN** an item is **missing** in the source column
- **THEN** its row cannot be selected

### Requirement: Review resolves every clash explicitly

**Review** SHALL list every planned write for each target. A write that adds an
item missing on the target SHALL need no decision. An item that is the same on a
target SHALL be listed as up to date, and nothing SHALL be written for it. For
every other item that exists on a target, review SHALL show what differs and
SHALL require a choice, with none preselected. **Apply** SHALL be unavailable
until every clash has a choice.

#### Scenario: Clash needs a decision

- **WHEN** the user reviews a copy of a macro that differs on the target
- **THEN** the review shows the difference, offers its choices with none selected, and Apply stays unavailable until one is chosen

#### Scenario: Already up to date

- **WHEN** a selected item is the same on a target
- **THEN** the review lists it as up to date and applying writes nothing for it

### Requirement: Clash choices by kind

Macros, workflow templates, custom shell profiles, and automations SHALL offer
**Replace**, **Keep both**, and **Skip**. **Keep both** SHALL add the source as
`<name> (n)` using the first free suffix from 2. A name is taken within its
kind and target if it exists, is a planned addition (including dependencies),
or was used by an earlier copy in the apply. Settings categories SHALL offer
**Replace** and **Skip**. **Replace** SHALL copy every category field from the
source.

#### Scenario: Keep both

- **WHEN** the user chooses **Keep both** for "Count" on a target that already has "Count"
- **THEN** applying adds the source copy on the target as "Count (2)" and leaves the existing one unchanged

#### Scenario: Keep both with a selected addition

- **WHEN** the target holds "Build", the user chooses **Keep both** for "Build", and the same plan adds the selected macro "Build (2)"
- **THEN** applying preserves the original "Build", adds the selected macro as "Build (2)", and adds the extra copy of "Build" as "Build (3)"

#### Scenario: Keep both with a dependency addition

- **WHEN** the target holds "Build", the user chooses **Keep both** for "Build", and the same plan adds "Build (2)" as an automation dependency
- **THEN** applying adds the dependency as "Build (2)" and binds the automation to it, while the extra copy of "Build" is added as "Build (3)"

#### Scenario: Settings category clash

- **WHEN** the Theme category differs on a target
- **THEN** review offers Replace and Skip only, and after Replace the Theme cell shows **same**

### Requirement: Review is invalidated when connections change

An open review SHALL be discarded, and the matrix shown again, when the source
or any chosen target connection stops being ready or is detached.

#### Scenario: Target disconnects during review

- **WHEN** a chosen target goes offline while review is open
- **THEN** the review closes, the matrix shows that column as **not ready**, and nothing is written

### Requirement: Copies are written through each target's own operations

Applying SHALL write each item to each target through that target server's
existing operations for its kind, under the target's own validation and
authorization. No server SHALL send an operation to another server. Every
write SHALL carry the target revision that review read. A revision conflict
SHALL skip that write and report it as **changed since review**. Writes SHALL
proceed item by item and SHALL NOT roll back. The matrix SHALL then refresh
from each server's state.

#### Scenario: Target changed after review

- **WHEN** another client edits a target's macros between review and apply
- **THEN** the revision-guarded write is refused, the item is reported as changed since review, and the other client's edit is kept

#### Scenario: One target refuses an item

- **WHEN** a target rejects one item during apply
- **THEN** the other independent items are still written

### Requirement: Apply reports a result for each item and target

The result SHALL report, for each item and each target, one of: added,
replaced, skipped, up to date, changed since review, blocked by dependency, or
failed. A failed write SHALL show the target's error.

#### Scenario: Result names a failure

- **WHEN** a target rejects a workflow template as over its size bound
- **THEN** the result shows that template and target as failed with the target's error

### Requirement: Item kinds carry only portable content

Macros SHALL carry their title, description, category, fields, and steps.
Workflow templates SHALL carry their name, description, category, opening
prompt, and steps. Step ids SHALL be assigned by the target. A macro or template
category that the target lacks SHALL be added to it. Only custom shell profiles
SHALL be rows. A copied profile SHALL be validated on the target, and review
SHALL warn when it is unavailable there.

#### Scenario: Discovered shell profile

- **WHEN** a server has a discovered `/bin/fish` profile
- **THEN** it has no row in the matrix

#### Scenario: Missing category

- **WHEN** a macro in category "Deploy" is added to a target that has no "Deploy" category
- **THEN** the target gains the "Deploy" category and the macro is in it

### Requirement: Workflow templates keep their step dependencies

A workflow template's portable content SHALL carry, on each step whose
dependencies differ from the default, `after`: the positions, counted from zero
and ascending, of the earlier steps it waits on. The default is nothing for the
first step and the step directly above for any other, and a step with the default
SHALL carry no `after`. A written template's steps SHALL wait on the target's own
steps at those positions, and comparison SHALL include the dependencies.

#### Scenario: Steps that start together

- **WHEN** a template whose first two steps wait on nothing and whose third waits on both is copied to another server, or exported, imported and copied
- **THEN** the written template has the same dependencies

#### Scenario: Flattened copy

- **WHEN** a target holds a template of the same name and steps in which each step waits on the one above, and the source's steps do not
- **THEN** the target's cell shows **differs**

#### Scenario: Linear template

- **WHEN** every step of a template waits on the step above it
- **THEN** its portable steps carry no `after`

### Requirement: Imported step dependencies are checked

A bundle SHALL be refused when a step's `after` is not a list of distinct
positions of earlier steps, or when a template has more than 200 dependencies,
counting default ones. A list that is out of order, or that states the default,
SHALL be accepted and read as the same template.

#### Scenario: A dependency on a later step

- **WHEN** the user imports a file in which a step's `after` names its own position or a later one
- **THEN** the import is refused with that reason

#### Scenario: A hand-written list

- **WHEN** an imported step names its dependencies out of order, or names only the step above it
- **THEN** the template compares the **same** as a server's copy of it

### Requirement: Portable settings categories

The portable settings categories SHALL be Appearance, Theme, Cursor,
Interaction, Shortcuts, Scrolling, Accessibility, Files, and AI. A category
SHALL carry the server-owned value of every field in that category. Remote
Access, Recording, Shell, Updates, and per-project layout state SHALL NEVER be
copied.

#### Scenario: Copying a settings category

- **WHEN** the user copies the Theme category from Local to vms
- **THEN** vms receives Local's theme values and no value outside the Theme category changes on vms

### Requirement: Automations arrive disabled with named references

A copied automation SHALL be written disabled on every target, whatever its
state on the source, and review SHALL say so. An automation's macro or shell
profile reference SHALL be carried as a named reference: the kind and the name
of the referenced item. A working directory SHALL be copied as text, and review
SHALL warn that it refers to a path on the target's machine.

#### Scenario: Enabled source automation

- **WHEN** the user copies an enabled automation to a target
- **THEN** it is written disabled on the target

### Requirement: Dependencies are resolved to reviewed items

When the target lacks the item an automation's macro or custom shell profile
reference names, review SHALL add that item to the copy as a dependency and
SHALL show it. When the target has the item, the reference SHALL bind to the
item that the dependency's own decision produces: Replace binds to the replaced
item, Keep both to the new copy, and Skip or up to date to the target's existing
item. A dependency that fails, is blocked, or changed since review SHALL block
the automation, which SHALL then be reported as blocked by dependency and not
written. A reference that resolves to no item SHALL block the automation in
review.

#### Scenario: Automation with a macro the target lacks

- **WHEN** the user copies an automation that runs macro "Clean worktrees" to a target without that macro
- **THEN** review adds "Clean worktrees" as a dependency, and applying writes the macro and then the disabled automation pointing at the new macro

#### Scenario: Keep both on a dependency

- **WHEN** the referenced macro differs on the target and the user chooses Keep both for it
- **THEN** the copied automation points at the new "Clean worktrees (2)", not the existing macro

#### Scenario: Dependency fails

- **WHEN** the dependency macro's write fails
- **THEN** the automation is not written and is reported as blocked by dependency

### Requirement: Secrets and literal content

Vault secrets SHALL NEVER be read, copied, or exported, because no copied kind
references the vault. Literal item content SHALL be copied exactly as stored,
including script text, field defaults, prompts, and shell-profile environment
values. Before **Export selected…** writes a file, it SHALL tell the user that
the file contains item content as plain text.

#### Scenario: Exporting a profile with environment values

- **WHEN** the user exports a shell profile that has environment values
- **THEN** the export notes that item content is written as plain text before the save dialog opens

### Requirement: Bundle file export

**Export selected…** SHALL write the selected rows from the source column, with
their dependencies, to a JSON bundle file that the user places through the
Desktop save dialog. The bundle SHALL record a format name, a format version,
the export time, the source server's label, and each item's kind, name, and
portable content, with references as named references. It SHALL NOT contain
server ids, item ids, or revisions.

#### Scenario: Exporting an automation alone

- **WHEN** the user exports only an automation that runs macro "Clean worktrees"
- **THEN** the bundle contains both the automation and "Clean worktrees"

### Requirement: Ambiguous dependencies block bundle export

If an item dependency matches multiple items of the same kind on the source,
using names trimmed and compared without case, export SHALL refuse the entire
selection before the Desktop save dialog. It SHALL show the referring item's
name and the duplicate dependency's kind and name.

#### Scenario: Two macros share a referenced name

- **WHEN** the user exports an automation that runs one of two source macros named "Build"
- **THEN** export shows which automation references the duplicate macro name "Build" and opens no save dialog

#### Scenario: Two custom shell profiles match a referenced name

- **WHEN** the selection contains an independent item and an automation that uses custom shell profile "Fish", and the source also has a custom profile named " fish "
- **THEN** export shows which automation references the duplicate shell profile name "Fish" and writes nothing from the selection

#### Scenario: Other source items share names

- **WHEN** the user exports an automation that references the only macro named "Build", and the source also has custom shell profile "Build" and two macros named "Test"
- **THEN** the bundle contains the automation and macro "Build"

### Requirement: Bundle file import

**Import file…** SHALL read a bundle that the user chooses and validate all of
it before showing anything. A valid bundle SHALL become a read-only column
named after the file. That column SHALL be usable as a source and never as a
target. A bundle SHALL be refused with a reason, and nothing from it shown or
written, when any of these hold:
- it is malformed;
- it has an unknown format or version;
- it is over size;
- it holds an unknown kind or a forbidden field;
- it holds two items with the same key;
- an item breaks its kind's bounds;
- a macro or custom shell profile reference names no item in the bundle.

Each macro title, description, and top-level step string SHALL be at most
16,384 UTF-8 bytes after JSON decoding.

#### Scenario: Round trip

- **WHEN** the user exports three macros from Local and imports the file
- **THEN** a read-only column named after the file shows those three items as **same** as Local

#### Scenario: Invalid bundle

- **WHEN** the user imports a file that holds an item id
- **THEN** the import is refused with that reason and no column is added

#### Scenario: Missing custom shell profile

- **WHEN** the user imports a file whose automation names custom shell profile "Fish" and the file holds no "Fish" item
- **THEN** the import is refused naming "Fish"

#### Scenario: Macro with escaped step text

- **WHEN** the user imports an exported macro with a Type step whose decoded text is within the byte bound and whose serialized JSON is larger due to escaped line breaks
- **THEN** the file column contains the complete Type step text from the export source

#### Scenario: Macro with a long title

- **WHEN** the user imports an exported macro whose title exceeds 200 characters and is within the decoded byte bound
- **THEN** the file column contains the complete macro title from the export source

#### Scenario: Macro string exceeds the byte limit

- **WHEN** an imported macro title, description, or step string exceeds 16,384 UTF-8 bytes after JSON decoding
- **THEN** the import is refused with a reason and no column is added

### Requirement: Review always answers
Review SHALL be enabled whenever the matrix is shown. Pressing it with no item ticked, or with no target server ticked, SHALL start no review, say which of the two is missing, and move focus to the first tick box of what is missing.

#### Scenario: Nothing ticked
- **WHEN** a user presses Review with no item ticked
- **THEN** no review starts, a notice says to tick the items to copy first, and focus is on the first item's tick box

### Requirement: Built-in shell profile references bind by name on the target

An automation's reference to a system or discovered shell profile SHALL be
carried as a built-in shell profile reference: a named reference to a profile
the target supplies itself, never to an item that is copied or exported. An
automation SHALL NOT carry both a shell profile and a built-in shell profile
reference. Review SHALL bind it to the target's one system or discovered
profile whose name matches, ignoring case and surrounding space, and SHALL
never add a dependency for it.

#### Scenario: Automation in a discovered shell

- **WHEN** an automation runs in the discovered profile "Zsh" and the user copies it to a target that has its own discovered "Zsh"
- **THEN** no shell profile is added as a dependency, and the copy is written pointing at the target's own "Zsh"

#### Scenario: Automation in the System default

- **WHEN** an automation runs in "System default" and the user copies it to another server
- **THEN** the copy is written pointing at that server's own "System default"

#### Scenario: Automation in a discovered shell round trip

- **WHEN** the user exports an automation that runs in the discovered profile "Zsh" and imports the file
- **THEN** the import is accepted, with no shell profile item in the file, and the column shows the automation

### Requirement: An unresolvable built-in shell profile blocks review

Review SHALL block an automation, with a reason naming the profile, when its
built-in shell profile reference matches no system or discovered profile on the
target, matches more than one, or the target's shell profiles cannot be read. A
custom profile of the same name SHALL NOT satisfy it.

#### Scenario: Target lacks the built-in shell

- **WHEN** the user copies an automation that runs in the discovered profile "Zsh" to a target whose only "Zsh" profile is a custom one
- **THEN** review blocks the automation with a reason naming "Zsh" and nothing is written for it

#### Scenario: Two built-in shells share the name

- **WHEN** the target has two discovered profiles named "Zsh"
- **THEN** review blocks the automation saying more than one shell profile has that name

### Requirement: Review warns about an unavailable built-in shell

When a built-in shell profile reference binds to a target profile that reports
itself unavailable, review SHALL warn with the target's reason. Built-in
profiles SHALL be read from the target's catalogue alone, so a custom profile
that cannot be read does not hide them.

#### Scenario: System default has no usable shell

- **WHEN** the user copies an automation that runs in "System default" to a target whose System default reports no usable system shell
- **THEN** review warns that "System default" is unavailable there, with that reason

#### Scenario: A custom profile cannot be read

- **WHEN** the target's catalogue loads but one custom profile's detail cannot be read
- **THEN** an automation that runs in "System default" still binds to the target's System default

### Requirement: A bundle records the version its content needs

A bundle that holds a workflow template step carrying `after` SHALL record format
version 3. Otherwise, a bundle that carries a built-in shell profile reference
SHALL record format version 2, and any other bundle SHALL record format version
1. A client that cannot keep what a version adds therefore refuses the file
instead of copying an automation without its shell, or a template without its
dependencies. Import SHALL accept versions 1, 2 and 3.

#### Scenario: Exporting an automation in a discovered shell

- **WHEN** the user exports an automation that runs in the discovered profile "Zsh"
- **THEN** the bundle records format version 2

#### Scenario: Exporting macros only

- **WHEN** the user exports three macros
- **THEN** the bundle records format version 1

#### Scenario: Exporting a template with step dependencies

- **WHEN** the user exports a template whose third step waits on its first two, with an automation in a discovered shell
- **THEN** the bundle records format version 3

### Requirement: Forbidden fields are structural

A forbidden field SHALL be a key named `id`, `macroId`, `shellProfileId`,
`revision`, `cursor`, `evaluatedThrough`, or `schemaVersion` in a structural
position of an item: its content, a macro field or step, a workflow step, a
shell profile's target, or an automation's trigger, action, or settings. Keys
inside a shell profile's environment, an automation's macro field values, or a
settings category's values SHALL NOT be forbidden fields.

#### Scenario: User-named keys that look like ids

- **WHEN** the user exports a shell profile with an environment variable named `id` and an automation whose macro field value is keyed `revision`, and imports the file
- **THEN** the import is accepted and both items are shown

#### Scenario: A structural id

- **WHEN** the user imports a file in which a macro field carries an `id`, or an automation's action carries a `shellProfileId`
- **THEN** the import is refused naming the forbidden field

### Requirement: Settings categories are shown by their sidebar names

Wherever Import & export names a settings category, in the matrix, in review
and in results, it SHALL show the name the Settings sidebar gives that
category, taken from the same definition. Settings items SHALL be ordered by
that name in all three. The category id SHALL remain the item's name in
comparison and in bundle files.

#### Scenario: Settings rows

- **WHEN** the matrix lists the AI, Appearance, Files, Interaction and Scrolling categories
- **THEN** their rows read **AI**, **Appearance**, **Files**, **Interaction** and **Scrolling**, as the sidebar does

#### Scenario: Order follows the shown name

- **WHEN** the matrix lists the Shortcuts category, whose id is `keyboard`, and the Scrolling category
- **THEN** Scrolling comes before Shortcuts, in the matrix and in review

#### Scenario: Review and results

- **WHEN** the user copies the Appearance category to a server where it differs
- **THEN** review asks what happens to **Appearance**, and the result names **Appearance**

#### Scenario: Bundle file

- **WHEN** the user exports the Shortcuts category and imports the file
- **THEN** the bundle names the item `keyboard`, and it joins the **Shortcuts** row

### Requirement: A cell with no copy to compare names where the item is

A cell whose column holds the item once, and which has no single source copy to
compare it with, SHALL say where the item is, beside the same glyph as
**same**: **On** and the server's name, or **In** and the file's name for an
imported bundle. The source column's own cell is one of these.

#### Scenario: Source cell

- **WHEN** Local is the source and holds a macro once
- **THEN** that macro's cell under Local reads **On Local**

#### Scenario: Item the source lacks

- **WHEN** Local is the source and a macro exists only on vms
- **THEN** its row shows **missing** under Local and **On vms** under vms

#### Scenario: Duplicate on the source

- **WHEN** Local is the source and holds two macros named "Build", and vms holds one
- **THEN** the "Build" row shows **duplicate name** under Local and **On vms** under vms

#### Scenario: Imported file as the source

- **WHEN** the imported file `setup.json` is the source and holds a macro
- **THEN** that macro's cell under the file reads **In setup.json**
