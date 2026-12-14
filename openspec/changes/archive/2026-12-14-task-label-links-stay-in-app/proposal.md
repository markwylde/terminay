## Why

A link inside a rendered task label navigates the whole workspace window. The
task surfaces render each checkbox label as inline Markdown (`linkify: true`)
and inject it with `dangerouslySetInnerHTML`, and nothing intercepts a click on
the result. So a project file containing `- [ ] see https://example.com/x`
turns a click on the label into a browser navigation: in the web/PWA client the
tab leaves the workspace for the target (or, for a relative reference, the
server's 404), losing open terminals and unsaved drafts (issue #1035).

This is the same class as the fixed Markdown preview bug (issue #778). The
preview was given click interception that stops the workspace navigating and
routes each link; the task label never got it.

## What Changes

- A rendered task label never navigates the workspace. Every link in a label is
  intercepted: a credential-free HTTP or HTTPS link opens through the normal
  external-link policy, and every other link — a relative reference, a
  `mailto:` link, a link whose URL carries credentials, an empty link, or a
  fragment reference — opens nothing and changes no location. A user-visible
  consequence is that those non-external links no longer do anything at all;
  they were never meant to open, and opening them sent the app away.
- The click handling a rendered Markdown preview already uses is shared with the
  task label, so the two surfaces route links the same way and a middle click or
  a modifier click is intercepted exactly like a primary click. A right click
  still opens no link and leaves the context menu alone.
- The shared handler also refuses a credentialed URL and an empty `href` for the
  preview, matching the credential-free wording its own requirement already
  carries and closing the same reload path there. Otherwise the preview's
  behaviour is unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: a rendered Markdown task label never
  navigates the workspace or changes its location, routing an external link
  through the external-link policy and opening nothing for any other link.

## Impact

- `src/components/file-viewer/tasks/taskView.tsx` — the label element
  (`TaskRow`) gains click handling.
- `src/components/file-viewer/preview/MarkdownPreview.tsx` — its click handler
  moves to a small shared module the task label also uses.
- `src/components/file-viewer/linkNavigation.ts` (new) — the shared handler.
- `src/components/file-viewer/grantTab.test.ts` — its assertion that the
  preview intercepts a click now reads the shared module.
- `scripts/folder-task-label-links.test.mjs` (new) — renders the real `TaskRow`
  and drives its label's click handling; added to `npm run test:documentation`.
- No API, protocol, or dependency changes.
