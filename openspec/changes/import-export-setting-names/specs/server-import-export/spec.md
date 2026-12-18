## ADDED Requirements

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

## MODIFIED Requirements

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
