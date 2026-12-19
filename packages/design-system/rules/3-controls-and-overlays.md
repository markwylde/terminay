# Controls and overlays

Menus, choices, dialogs, buttons, search and saving.

## 27. Build every menu the same way

A button and its open menu are one shape: the same fill, one outline around both, and no line between. If it opens upwards, they join at the top.

Every panel a button opens bleeds into that button, whether it is a menu, a card, a list or a form. Its edge meets the button's edge, one side lines up with the button, and the button takes its fill. Nothing points back at the button: no caret, no arrow, no gap. Build it on `Popup` with `anchor` (or `MenuButton` or `Choice`), never placed by hand.

One icon slot, one label line, shortcuts at the end, deleting last and after a line. Right-click and long press open the same menu and highlight its row.

In a terminal, an app that uses the mouse gets the right-click, and long press selects text. Shift and right-click always opens the menu.

An ellipsis means the action asks something first. A chevron at the end of a row means it opens another menu.

- **Do:** Phone: **The same menu as a sheet.** Its button stays highlighted behind. Wide: **The button opens into its menu.** Shortcuts end under its icon.
- **Don't:** **A card floating near a button** that does not look pressed, or a caret or arrow pointing back at it.
- **Checked by:** component

## 28. Make every choice look the same

On a phone a choice is a row with its value and a down chevron. From 600px it is a box under its label, like any other field, up to 320px wide. Its whole box opens it.

In a card of settings the choice's box sits at the end of its row from 600px, up to 240px wide.

How many options there are decides what opens:

- 2 to 7: a menu, or a sheet on a phone.
- More: a list with search.
- On or off: a switch, with no menu.

- **Do:** Phone: **One look.** Only what opens is different. Wide: **One box under each label.** Only what opens is different.
- **Don't:** Phone: **Three controls for one idea:** a browser menu, a search box and a pair of buttons. Wide: **A phone row stretched out.** The value is far from its label, and nothing looks like a control.
- **Checked by:** component

## 29. Search inside long lists

More than seven options get a search field and group headings. The current choice has a tick, and what you type is matched anywhere in the name.

- **Do:** **Search first,** then groups. Type to find it.
- **Don't:** **Every model in one list,** running off the screen.
- **Checked by:** component

## 30. Use four kinds of button

- **Primary:** the one next step.
- **Outlined:** other actions.
- **Quiet:** text only, in a row or toast.
- **Danger:** red text, and filled red only to confirm.

On a page the primary comes first. A button's fill sits on the ruler, not its label.

In a dialog the buttons end on its verb. They sit together at the dialog's trailing edge: any others, then the way back, then the primary or filled danger button last. They wrap there too.

- **Do:** **Primary, outlined, danger and quiet,** in that order on a page. **Cancel, then the verb,** at a dialog's trailing edge.
- **Don't:** **Five shapes and four colours,** all shouting. **The verb first in a dialog,** where people reach right to go ahead.
- **Checked by:** lint

## 31. Confirm only what cannot be undone

Name the thing, say what is lost, and put the verb on the button, last, with Cancel just before it. Focus starts on Cancel.

If a menu opened it, the menu closes first. Nothing stacks on it but its own choice's options, which open over it and leave it where it is.

- **Do:** **The name, the loss and the verb.**
- **Don't:** **The browser's own box.** Which recording, and OK to what?
- **Checked by:** lint

## 32. Offer Undo instead of asking

If the server can put it back, just do it and offer Undo for 10 seconds. The time stops while the toast has the pointer or focus.

One toast at a time. It sits on the ruler at the bottom and never holds an error.

- **Do:** **Done, with a way back.**
- **Don't:** **A question every time** teaches people to press Yes.
- **Checked by:** test
- **Product behaviour:** specified by its own OpenSpec capability

## 33. Save settings as they change

Settings and edited documents save on their own. If a save fails, the control returns to its saved value. The message starts with that value, then says why, and goes when a save works.

Typed text is never thrown away: it stays, marked not saved, with Try again.

Schedules, prompts and addresses apply only when you leave the field. Other text also saves after a second without typing.

- **Do:** **The switch went back to on.** The typed command stays, marked not saved.
- **Don't:** **A switch that has not switched,** and an edit lost by going back.
- **Checked by:** test
- **Product behaviour:** specified by its own OpenSpec capability

## 34. Create with one button that always works

Only a form that makes something new has a button. It names what it makes and is never disabled: pressing it shows what is missing.

Leaving a half-filled form keeps it as a draft, without passwords or keys.

- **Do:** **Create trigger was pressed.** Focus moved to the field that needs you.
- **Don't:** **Submit is dead** and nothing says why.
- **Checked by:** test
- **Product behaviour:** specified by its own OpenSpec capability

## 35. Name every icon

Only Back, Close, Add, Search and More may be a bare icon. Everything else has words, or goes under More.

An exception is a sidebar's toggle, beside the column it shows: the panel icon, pressed while the sidebar shows (`SidebarToggle`).

Three more exceptions belong to a bot's chat: the cog at the end of a bot's header, which opens its menu (`MenuButton` with `icon="settings"`), the paperclip that attaches files in a bot's composer (`IconButton` with `icon="attach"`), and the download arrow at the end of a message's file chip, whose name opens the file's preview.

Each has a spoken name. A tooltip may add a shortcut, but is never the only place to learn what something does.

- **Do:** Phone: **Search and More.** The rest is in the sheet. Wide: **The main action has words.** Search and More do not need them.
- **Don't:** **Six guesses.** Touch cannot even hover for the answer.
- **Checked by:** lint

## 36. Put search at the top of its list

Search is the first row of the list it searches. Its icon uses the mark slot, so the text sits on the label line.

It filters as you type, says how many match, and Escape clears it before it closes anything.

- **Do:** **Search, marks and labels** share the two lines.
- **Don't:** **A pill in the corner,** away from what it searches.
- **Checked by:** component

## 37. Size controls for the pointer

The device's main pointer decides, at every width. Touch gets 44px targets throughout, so a tablet with a trackpad still gets them. A mouse gets 32 to 36px.

**Turn on Touch in the bar** to see every wide frame change.

- **Do:** Phone: **Always touch sizes** on a phone. Wide: **Tabs, filters, rows and buttons** all follow the pointer.
- **Don't:** **20px targets** whatever you are holding.
- **Checked by:** test

## 38. Let text grow

Sizes follow the reader's text setting. Every height here is a minimum: rows get taller and text wraps.

If tabs stop fitting on one line, the page uses a sidebar, or rows when there is no room for one.

- **Do:** **The same rows at large text.** Nothing is lost.
- **Don't:** **Fixed heights** cut the sentence off.
- **Checked by:** test
