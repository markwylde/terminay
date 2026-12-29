# Terminals and workspace

The parts around your work, and the terminal itself.

## 48. Give a terminal the whole pane

A terminal is content, not a card. It reaches every edge of its pane with no radius, border or shadow.

Its text sits 8px in, off the ruler: every pixel is a column.

- **Do:** **Edge to edge,** 8px in.
- **Don't:** Phone: **70px of columns** lost to a frame. Wide: **A framed terminal** loses columns on every side.
- **Checked by:** test

## 49. Leave the keyboard to the terminal

Escape clears a typed search, then closes the top menu, sheet or dialog. With none left it goes to the terminal or editor. It never closes a window or means Back.

Only a shortcut with a modifier can leave a terminal, and each can be changed. Nothing takes focus by itself.

- **Do:** **First Escape closes this.** The next goes to vim.
- **Don't:** **One Escape leaves vim's page** instead of insert mode.
- **Checked by:** test

## 50. Never cover a live prompt

Agents and bots ask through the tab's dot, the bell or the switcher. Nothing floats over a terminal unless you opened it, and nothing resizes it. A toast appears only on the page that caused it.

One thing may take rows: an agent asking permission in its own terminal. Its request is a row at the bottom of the pane, under the output it is about, and nothing covers it.

- **Do:** Phone: **The header says it.** Press it to switch. Wide: **quackui's dot** says it, in the tabs you can already see.
- **Don't:** **A card over the line you are typing.**
- **Checked by:** test

## 51. Keep project tabs as they are

**An exception.** Project tabs and terminal tabs look different on purpose, because one holds the other.

- **Project:** the open tab flows into the bar below it, in the project's colour.
- **Terminal:** a rounded fill inside that bar.
- **Place in a page:** an underline.

In Light appearance, tab labels meet 4.5:1 on their tinted surfaces and enabled close icons meet 3:1. In Dark appearance, white text on a project's colour meets 4.5:1. When there are too many tabs, both rows behave as they do today.

Don't reuse the project shape anywhere else. Below 600px the project and terminal become one row that opens the switcher.

- **Do:** Phone: **Where you are, and how many are open.** Wide: **terminay's tab and its bar are one shape,** and its terminals sit inside.
- **Don't:** Phone: **Two scrolling rows of tabs,** in two styles. Wide: **Both rows made the same,** so nothing says the terminals belong to terminay.
- **Checked by:** component

## 52. Indent every tree by 16px

Files, folders, agents and changes share one tree: a chevron slot on the ruler, an icon slot, then the label. Each level adds 16px.

After four levels the indent stops growing on a phone.

- **Do:** **Every level is one step** from the ruler.
- **Don't:** **Three trees** start in three places and step differently.
- **Checked by:** component

## 53. Show which split has focus

A 2px accent line tops the focused pane. The others keep full contrast, because you are still reading them.

A divider is 1px with an 8px grab area, and can be moved with the keyboard.

- **Do:** **The left pane has focus,** and both can be read.
- **Don't:** **The other pane fades** just when its tests finish.
- **Checked by:** component

## 54. Let people arrange the status bar

Everything in the bar is an item. Each person puts it in the bar, in the popup, or away.

- **Bar:** always in view. It can be turned off.
- **Popup:** opens from the end of the bar, as one shape with its button.
- **Space** pushes what follows to the right. **Separator** draws a line.

Server load and Terminay's own load are separate items, and nothing is measured while it is out of view. What does not fit moves to the popup.

It saves as you drag, per device. On a phone the bar stays optional and the popup is a sheet.

The bar keeps its own 26px height for every pointer. Its buttons are a full target wide and as tall as the bar, because a taller target would reach over the terminal's last line (rule 50).

- **Do:** **Try it:** drag CPU from the popup into the bar.
- **Don't:** **All or nothing.** Everyone gets the same items in the same order.
- **Checked by:** test
- **Product behaviour:** specified by its own OpenSpec capability

## 55. Give a phone the keys it lacks

While the keyboard is open, one 44px row above it has Esc, Tab, Ctrl and arrows. It scrolls sideways for more; it is the one strip that may.

The header folds away, so the terminal keeps its lines.

- **Do:** **44px keys,** and the prompt is still in view.
- **Don't:** **No way to press Ctrl+C,** and two header rows over four lines.
- **Checked by:** component

## 56. Open big things as pages

Settings and recordings are a page on a phone and a window inside Terminay from 600px. Bots and projects stay pages. A dialog only asks one thing.

There is one window of each kind, and you can still use what is behind it. Opening it again brings it forward. Closing it returns focus to where you were.

- **Do:** Phone: **A page,** with a way back. Wide: **A window** you can move, with its own sidebar.
- **Don't:** **Settings in a dialog,** with a dialog inside.
- **Checked by:** component
- **Product behaviour:** specified by its own OpenSpec capability

## 57. Say when a terminal loses its connection

A strip covers the last line, because you cannot type there anyway. It says since when, and goes when the connection is back.

Nothing resizes, and the output stays readable. Keys pressed meanwhile are dropped, so nothing runs by surprise later.

- **Do:** **The strip says it,** and the tab repeats it.
- **Don't:** **It looks alive.** Nothing you type arrives.
- **Checked by:** test
- **Product behaviour:** specified by its own OpenSpec capability
