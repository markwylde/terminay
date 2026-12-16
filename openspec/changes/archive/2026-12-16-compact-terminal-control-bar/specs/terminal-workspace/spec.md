## MODIFIED Requirements

### Requirement: Control bar and takeover presentation

The owning surface SHALL show no controller badge or control affordance. A write-authorized observer SHALL show takeover UI only while it does not hold the presentation lease, as a full-width terminal bar with one quiet "Take control" action whose accessible name is "Take control of this terminal". While a different live attachment is the holder the bar SHALL read "Another device has control."; while the lease is released or expired and no attachment holds it, the bar SHALL read "No device has control.". The action SHALL request the same explicit acquire or takeover as before. A lease conflict SHALL be normal read-only presentation state, not a connection failure. The control bar SHALL be an opaque themed layout row above the terminal viewport that reserves its own height and never covers terminal output, the cursor, or the emulator input surface. Its geometry and appearance SHALL come from the one shared renderer component and stylesheet in desktop and browser clients, and SHALL remain stable across active-tab changes.

#### Scenario: Sole attachment

- **WHEN** a sole local or remote attachment owns a terminal
- **THEN** it silently owns and fills that terminal with no controller or read-only badge

#### Scenario: Another device holds the lease

- **WHEN** a different live attachment holds the presentation lease
- **THEN** the write-authorized observer sees a full-width bar reading "Another device has control." with a "Take control" action
- **AND** the state is presented as normal read-only presentation, not a connection failure

#### Scenario: No device holds the lease

- **WHEN** the presentation lease is released or expired and no attachment holds it
- **THEN** the write-authorized observer sees the bar reading "No device has control." with a "Take control" action

## ADDED Requirements

### Requirement: Compact control bar

The control bar SHALL be one line at the default text size in any pane at least 320px wide: a device mark in the 20px icon slot 16px in from the pane's left edge, the sentence in small secondary text, and the action ending 16px in from the pane's right edge. The 16px inset is the terminal-side band edge at every width. The bar SHALL have no vertical padding of its own, so its height is the action's pointer target plus its 1px bottom rule: 33px with a mouse and 45px with touch, whatever the width. When the reader's text setting makes the sentence wrap, the bar SHALL grow rather than clip, and when the sentence no longer has room beside the action, the action SHALL move to its own line, still ending 16px from the right edge, rather than cover any word.

#### Scenario: Touch pointer

- **WHEN** the observer uses a touch pointer at the default text size in a 320px or wider pane
- **THEN** the sentence and action sit on one line
- **AND** the bar is 45px tall, a 44px target plus the 1px rule

#### Scenario: Mouse pointer

- **WHEN** the observer uses a mouse at the default text size in a 320px or wider pane
- **THEN** the sentence and action sit on one line
- **AND** the bar is 33px tall, a 32px target plus the 1px rule

#### Scenario: Larger text

- **WHEN** the reader's text setting is large enough that the sentence no longer fits on one line
- **THEN** the sentence wraps and the bar grows, with no text cut off
- **AND** the action never overlaps the sentence and stays inside the bar
