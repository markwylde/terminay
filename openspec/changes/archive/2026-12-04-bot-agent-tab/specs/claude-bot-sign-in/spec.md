## MODIFIED Requirements

### Requirement: Guided Claude subscription sign-in

Claude Code bots SHALL offer **Sign in with Claude** in Configure › Agent › Sign-in alongside the sign-in-token and API-key options. Pressing Sign in under it SHALL start the bot container if needed and run Claude’s own subscription login command as the bot user, in its own home. The surface SHALL show the command’s output and allow input, including copying its browser URL and pasting the browser-issued authorization code. It SHALL explain this code-paste flow without assuming the browser can reach the container’s loopback listener. Successful command completion SHALL select the saved login for subsequent executions. Failed or cancelled sign-in SHALL leave the selected sign-in unchanged.

#### Scenario: Browser approval from another machine

- **WHEN** a user chooses Sign in with Claude for a stopped bot, presses Sign in, and the browser displays an authorization code
- **THEN** Terminay starts the container and shows the login terminal, accepts the pasted code, and selects the saved login only after successful command completion

#### Scenario: Cancelled login

- **WHEN** the user closes the login terminal before completion or the login command fails
- **THEN** the bot’s selected sign-in remains unchanged and the user can retry
