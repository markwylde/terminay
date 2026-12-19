## Context

The project bar draws one leading button for two columns: a project's Folders tree, or Home's sidebar while Home is selected. `src/App.tsx` hand-draws it and switches its class, handler and label on `isHomeSelected`. The Home label is the project sidebar's, "Toggle file explorer", and neither branch sets `aria-pressed`; the state reaches only a CSS modifier class.

The design system has `SidebarToggle` for this control. It takes `open`, `side` and `label`, sets `aria-pressed`, and colours the icon by that attribute. Bot tabs already use it.

## Goals / Non-Goals

**Goals:**
- Home's toggle has an accurate name and a pressed state that follows the Home sidebar, however the sidebar was shown or hidden.
- It is `SidebarToggle`, not another hand-drawn button.

**Non-Goals:**
- The project's **Toggle folders** and **Toggle file explorer** buttons. The issue is about Home.
- Renaming the "Toggle file explorer sidebar" command, which serves projects and Home alike, or Home's own "Show sidebar"/"Hide sidebar" entry in the Command Bar.
- The compact bar, which has no toggle on Home.

## Decisions

1. **Name it "Toggle Home sidebar".** It follows "Toggle folders": the verb, then the column it answers for. *Alternatives:* the component's default "Toggle sidebar" says nothing about which one, and a project's bar also has a sidebar; "Show sidebar"/"Hide sidebar" changes the name along with the pressed state, so a screen reader would announce the state twice and in conflict.

2. **Home renders `SidebarToggle`; a project keeps its button.** The leading box renders one or the other. `open` is `isHomeSidebarVisible`, the same value the sidebar is drawn from, so the button cannot disagree with the sidebar whether it changed by click, shortcut, command or drawer dismissal.

3. **The component keeps its own size.** `SidebarToggle` is 32px for a mouse (rule 37). The 40px bar leaves 30px inside its usual 5px padding, so Home's toggle box uses 4px instead and takes the 2px from its trailing padding, which leaves the Home control where it was. The icon is 14px, like the house beside it. For touch the component asks for 44px, which the 40px bar cannot give in height: the toggle gets the 44px width and the 32px the box leaves, where the old button had 30px. The box is already outside the window's drag region. Colour, pressed look, hover and focus ring stay the design system's, so hover and corner radius differ by a shade from the project's own toggles in the same place.

4. **The toggle box carries `tds-dark` on Home.** The project bar has no light theme, so without it a light system setting would draw the pressed icon near-black on the near-black bar. The class goes on the box, as `HomeView` does, rather than through the `Dark` component: the toggle opens nothing that needs the scheme context, and no wrapper comes between the bar and its children.

No security or architectural boundary is crossed: this is renderer-only presentation.

## Risks / Trade-offs

- [Tests that find Home's toggle by its old name stop finding it] → every use of the label in `e2e/` and `scripts/` is checked, and those that run on Home use the new name.
- [The bar's `App.css` and the component's CSS both style the button] → the bar's rules set size only, and an E2E asserts that the colour differs between states and, under a light system setting, that the pressed icon is still light.
