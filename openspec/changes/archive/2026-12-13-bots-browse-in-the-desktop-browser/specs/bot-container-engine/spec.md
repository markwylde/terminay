## ADDED Requirements

### Requirement: Bots browse the web in the desktop browser

Every work session's environment instructions SHALL make the shared desktop's Chromium the bot's main way to use the web, name the tools that drive it, and say why: the user watches that desktop, can sign in for the bot and can pick up where it left off. They SHALL keep the agent's built-in web search and fetch tools for edge cases only. Terminay SHALL NOT disable those tools for work sessions.

#### Scenario: Work session context

- **WHEN** a work session's context is built
- **THEN** it tells the bot to search, read pages, sign in and fill forms in the desktop browser with `terminay-browser open`, `terminay_browser` and `terminay_desktop`, explains that the user can watch, sign in and take over, and limits built-in web search and fetch to edge cases

#### Scenario: Built-in web tools stay enabled

- **WHEN** Claude Code or Codex is launched for a work session
- **THEN** its launch arguments do not disable its built-in web search or fetch tools
