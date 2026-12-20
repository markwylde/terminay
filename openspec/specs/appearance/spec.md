# appearance Specification

## Purpose

Let a person choose how Terminay looks, Dark, Light or System, and keep every screen, terminal, menu, dialog and native window part on that one appearance, through the design system's token sets.

## Requirements

### Requirement: Appearance setting
The device's Settings › Appearance SHALL offer an **Appearance** choice of **Dark**, **Light** and **System**, with Dark as the default. The choice SHALL belong to the device, not the server, SHALL survive a restart or reload, and SHALL apply to every window of the app on that device as soon as it is saved, without a reload, whether or not a server is reachable.

#### Scenario: The default
- **WHEN** a user who has never chosen an appearance opens the app on a light operating system
- **THEN** the main window, Home and terminals are dark

#### Scenario: Choosing Light
- **WHEN** the user chooses Light in Settings
- **THEN** the main window, Home, terminals and Settings turn light without a reload

#### Scenario: Choosing Dark again
- **WHEN** the user then chooses Dark
- **THEN** every window turns dark again

#### Scenario: A value it does not know
- **WHEN** the stored appearance is missing or not one of dark, light or system
- **THEN** the app uses Dark

#### Scenario: Another device
- **WHEN** one device chooses Light and another device is connected to the same server
- **THEN** the other device keeps its own appearance

### Requirement: System follows the operating system live
When the appearance is **System**, every screen SHALL use the light palette while the operating system's colour setting is light and the dark palette while it is dark, and SHALL change when the operating system's setting changes, without a reload.

#### Scenario: The system turns light
- **WHEN** the appearance is System and the operating system switches from dark to light
- **THEN** the open windows turn light

#### Scenario: The system turns dark
- **WHEN** the appearance is System and the operating system switches back to dark
- **THEN** the open windows turn dark

### Requirement: Every screen follows the appearance
The main window, Home, terminal panes and their overlays, popups, menus, dialogs, Settings, popped-out windows, the frame of app windows and the phone layout SHALL take their colours from the design-system tokens and use the palette the appearance selects. Editors (code, diff, Documentation), What's New and bot banners SHALL be given the same appearance. No product screen SHALL hold itself to one palette against the appearance.

#### Scenario: Light everywhere
- **WHEN** the appearance is Light
- **THEN** the tab bar, sidebar, Home, a terminal, a context menu, a dialog and Settings all have light grounds and dark text

#### Scenario: A phone-width window
- **WHEN** the appearance is Light and the window is 390px wide
- **THEN** the compact layout and its drawer have light grounds and dark text

#### Scenario: A code editor
- **WHEN** the appearance is Light and a file is open in the file viewer
- **THEN** the editor uses its light theme, and switches to its dark theme when the appearance turns dark

### Requirement: Terminals have a light palette
A terminal SHALL use the dark terminal palette when the appearance resolves to dark and the light terminal palette when it resolves to light. Both palettes SHALL be editable in Settings › Theme. A tab-hue colour SHALL be re-lit for the palette's ground. A running terminal SHALL change palette when the appearance changes, without restarting its session.

#### Scenario: A light terminal
- **WHEN** the appearance is Light and a terminal is open
- **THEN** the terminal's background is light and its default text is dark

#### Scenario: Readable colours
- **WHEN** the light palette is at its defaults
- **THEN** its foreground has at least 4.5:1 contrast on its background and each normal ANSI colour except white has at least 3:1

#### Scenario: Switching while a program runs
- **WHEN** the appearance changes while a terminal shows output
- **THEN** the terminal redraws in the other palette and its session keeps running

#### Scenario: Editing the light palette
- **WHEN** the user changes the light palette's foreground in Settings › Theme
- **THEN** light terminals use the new colour and dark terminals are unchanged

### Requirement: Native window chrome follows the appearance
Terminay Desktop SHALL apply the appearance to native window chrome, including the Windows title-bar overlay and the window's ground before it paints, and to the About window, so they agree with the renderer in every appearance and update when it changes. The startup loading state and the recovery document SHALL stay dark in every appearance.

#### Scenario: Light About window
- **WHEN** the appearance is Light and the user opens About
- **THEN** the About window has a light ground

#### Scenario: Loading stays dark
- **WHEN** the appearance is Light and Desktop starts
- **THEN** the loading state is the dark loading state with the white glyph
