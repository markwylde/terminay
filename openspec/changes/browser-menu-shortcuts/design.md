## Context

The browser menubar and compact application menu share their menu items.
Four entries fabricate a keydown and pass through the current keyboard
bindings. Other application commands already send `terminay-app-command`,
which the workspace forwards to `executeCommandOnActiveProject`, the
dispatcher it also uses for commands from the native host.

## Decisions

- Give each shared command menu row an application command identifier.
  Selection sends that identifier through the existing event after the menu
  closes. This keeps invocation independent of the keyboard resolver and
  lets the same identifier look up the shortcut. The four IDs are
  `new-terminal`, `new-project`, `set-project-root-folder-to-working-directory`
  and `toggle-file-explorer-sidebar`. Both the shortcut table and existing
  workspace command handlers use those IDs. Browser Edit operations
  and host navigation keep their existing handlers.
- Read the effective shortcuts through the settings hook under the existing
  provider that wraps the menubar and the workspace containing the compact
  sheet. Missing settings use the defaults, including during initial load.
  An explicitly cleared binding remains empty. Reuse the platform label
  formatter and derive `aria-keyshortcuts` from the same accelerator using
  `Meta` for Command, `Control` for Control, and names such as `Escape` and
  `Plus` for special keys. A blank binding omits the hint element and the
  accessibility attribute.
- Keep dispatch within the browser renderer and its existing command checks.
  Host negotiation, server authority and Desktop native menu dispatch keep
  their existing boundaries. This change requires no persistent settings
  migration.

## Verification

Rebind New terminal tab and give its former shortcut to Close active tab.
Check the visible and accessibility hints and the terminal count. Clear the
other three bindings and verify the workspace actions and absence of hints.
In the compact sheet, verify a cleared command and a rebound command that
already used named dispatch. Unit-test ARIA names on both platforms.
