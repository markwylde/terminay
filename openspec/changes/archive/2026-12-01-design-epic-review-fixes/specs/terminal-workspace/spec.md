## MODIFIED Requirements

### Requirement: Terminal link and input safety

Terminal content SHALL be treated as untrusted text. Modifier-clicking a detected or OSC-8 HTTP or HTTPS link SHALL open that credential-free URL in the system browser; other schemes and URLs with credentials SHALL be rejected. A pointer device SHALL require a modifier click to open a link. A touch tap on a link SHALL NOT open it; it SHALL show a link menu with **Copy text**, which copies the link's visible text, **Copy link**, which copies its URL, and **Open link**, which opens it as a modifier-click does. On iOS and Android the menu SHALL also offer **Open in browser**, which hands a credential-free HTTP or HTTPS URL to the platform browser app through its URL scheme so it opens outside an installed web app. A tap on a link SHALL NOT focus the terminal, and SHALL be recognised whatever the foreground program is doing without reaching that program as a button report it never saw pressed. A browser client SHALL open an external URL and write the clipboard within the user activation that requested it. Paste and external drop behaviour SHALL remain user initiated. Screen-reader and reduced-motion settings SHALL be honoured. Secrets typed in a terminal SHALL NOT be collected by default; recording has its own explicit policy.

#### Scenario: Modifier-clicking a link

- **WHEN** a user modifier-clicks a detected `http://` or `https://` terminal link, including an OSC-8 hyperlink
- **THEN** that credential-free URL opens in the system browser

#### Scenario: Clicking a link without a modifier

- **WHEN** a user clicks a terminal link with a pointer device and holds no modifier
- **THEN** the link is not opened

#### Scenario: Tapping a link on touch

- **WHEN** a user taps a terminal link on a touch device
- **THEN** the link is not opened and the terminal is not focused
- **AND** a menu offers Copy text, Copy link, and Open link

#### Scenario: Copying an OSC-8 hyperlink's text

- **WHEN** a user taps an OSC-8 hyperlink and chooses Copy text
- **THEN** the clipboard receives the text shown in the terminal, not the URL

#### Scenario: Opening in the platform browser

- **WHEN** a user on iOS or Android taps an `https://` link and chooses Open in browser
- **THEN** the URL is opened through the platform browser's URL scheme rather than an in-app sheet

#### Scenario: Unsafe link

- **WHEN** a terminal link uses another scheme or contains credentials
- **THEN** opening it is rejected

#### Scenario: Tapping a link inside a mouse tracking program

- **WHEN** a user taps a terminal link while the foreground program is in mouse tracking mode
- **THEN** the link menu is shown
- **AND** no button report the program never saw pressed is sent

#### Scenario: Opening a link from a browser client

- **WHEN** a browser client opens a terminal link or copies a selection
- **THEN** the browser is asked within the user activation that requested it, so a browser that gates windows and the clipboard on a live activation still honours the request
