# ADR-0165: A panel a button opens is the shared popup anchored to it, and the popup marks its button

Status: accepted
Date: 2026-12-04
Supersedes: none

## Context

ADR-0156 put repeated controls in `packages/design-system`, and design rule 27 says a button and its menu are one shape. The package's `Popup` draws that shape, but only when it is given the button as `anchor`, and then only if the caller also copies the join state back onto the button. Panels whose content was not a list of menu items (header popovers, cards, forms, a macro queue, a menu bar) went on placing themselves: a few pixels below the button, some with a caret pointing at it, and the old point menu was fed a button's rectangle. Issue #805 found thirteen of them.

## Decision

1. **Any panel opened from a button is the shared `Popup` with `anchor` set to that button**, whatever it holds: menu items, a card, a list with its own controls, or a form. It is joined to the button from 600px of window and a sheet under that. Plain menus use `MenuButton` or `Choice`, which are built on it.
2. **The popup marks its anchor.** While open it sets `data-joined="bottom|top|sheet"` on the anchor element and keeps it set across re-renders. The package styles that attribute as the joined button, so the join does not depend on the caller copying state back.
3. **No caret, arrow or pointer is drawn at a button.** The join is the only link between a panel and its button.
4. **Placement, outside-press, Escape and focus return belong to the popup.** A product component does not position a panel against a button itself. A panel popup keeps Tab inside itself and lets shortcut chords reach the window. A popup opened from inside another stacks on it, and otherwise one popup is open at a time.
5. **Right-click and long press open at the pointer**, through the package's context menu or the app's point menu, because no button opened them. Menus the operating system draws and lists that open as you type in a field are outside this decision.
6. **Carets are checked statically and joins at runtime.** The design system's rules test rejects caret-shaped pseudo-elements in product stylesheets. The end-to-end suite asserts that the panels it opens are joined to their buttons.

## Consequences

- Every button-anchored panel shares one look, flips above when there is no room below, and follows its button into another window.
- A panel reached by no end-to-end test could still be placed by hand. Review against rule 27 (ADR-0157) is the remaining guard.
- A component cannot keep its own panel geometry against a button. New panel types are new `Popup` content, not new positioning code.
- The popup writes one attribute to a DOM node it does not render. React leaves attributes it does not manage alone, so this is stable, but the node must be the real button element.
- Third-party overlays (Dockview's tab overflow) sit outside this until they can be given a Terminay control.
