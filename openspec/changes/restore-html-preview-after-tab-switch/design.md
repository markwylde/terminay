## Context

Dockview detaches the inactive panel's DOM when another tab in its group is selected. React retains the file panel and its prepared HTML, but Chromium discards an iframe's browsing context when it leaves the document. On reattachment, the proxy document starts again and announces readiness. The preview listener still remembers sending the document to the previous proxy, so it ignores the new announcement and leaves an empty proxy.

## Goals

Restore the currently prepared HTML page when its sandbox proxy starts again. The visible and pending draft frames keep their existing independent lifecycles.

## Decisions

Send a page's prepared HTML when its current proxy announces readiness. Check the iframe's live `contentWindow` when the message arrives. Each page built from the draft has its own frame and message listener, so a ready event from an older frame can only initialize its own document. The proxy announces readiness when its document starts, reserves that message for itself, and accepts one document per proxy instance. Its nested page remains subject to the existing navigation guard.

Keeping every file iframe connected would retain all inactive pages and their scripts. Remounting Preview on every view change would discard a live iframe when the workspace simply hides it on a worktree switch. The existing proxy signal distinguishes a new document from a frame that stayed connected.

## Risks and Trade-offs

The page's own script state, scroll position, and other transient state can restart when Chromium destroys the frame. The restored page uses the already-built HTML, including its inlined assets, and requires no extra project file reads. The opaque-origin boundary, sandbox options, content security policy, navigation handling, and user-gesture filtering in ADR-0038 and ADR-0042 still apply.
