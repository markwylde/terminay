# Long content

Chat, code, changes, logs and tables.

## 58. Scroll wide things inside themselves

Code, logs and tables scroll sideways in their own block. The page never does. The text starts on the ruler and the block hangs past it.

- **Do:** **Only the code scrolls,** and its first letter is on the ruler.
- **Don't:** Phone: **The code pushes the page sideways.** Wide: **A box** moves the code off the line its text is on.
- **Checked by:** test

## 59. Keep chat on the ruler

Every message starts on the same line. Yours has a tinted background that hangs like a row; the bot's has none.

The composer is a field at the bottom, growing to six lines.

- **Do:** **One line for both voices.** The tint says who.
- **Don't:** **Bubbles on two sides** leave a third of the width empty and fit code badly.
- **Checked by:** component

## 60. Do not move what someone is reading

New output follows only if you are already at the bottom. If you scrolled up, the page holds still and a button says how much is new. It may float over old output, never over a live prompt.

Reload, resize and reconnect keep your place.

- **Do:** **Still where you were,** with a way to the end.
- **Don't:** **Each new line** throws you to the end.
- **Checked by:** component

## 61. Show changes in one column, then two

These are the defaults: one column below 960px, side by side from there. The reader can pick either in settings, and their choice wins at every width.

Signs as well as colour, and long lines wrap with a hanging indent.

- **Do:** **Line number, sign, code.** The number starts on the ruler.
- **Don't:** Phone: **Two halves** too narrow to read, told apart by colour. Wide: **Colour alone** says what changed.
- **Checked by:** component

## 62. Fold a table before it scrolls

On a phone each row becomes a title and one line of details, most useful first. Numbers align right. Only data with no natural title, such as a CSV file, scrolls sideways.

- **Do:** Phone: **Title, then details.** Wide: **Columns,** with numbers lined up.
- **Don't:** **A grid of boxes** and numbers that do not line up.
- **Checked by:** component

## 63. Pin a notice flush, and let its words lead

A notice pinned over a scrolling list sits flush under the header and runs to both edges of its pane. No gap above it shows text sliding past. Its mark and words start on the ruler.

When the notice leads to one place, the whole notice is the button: pressing its words goes there. No Open beside it. Any rarer action, such as marking everything read, belongs in the page's menu.

- **Do:** **Flush under the header,** and the words open what they count.
- **Don't:** **A gap above the band** where text scrolls past, and **Open and Mark all read** beside words that could do it alone.
- **Checked by:** test

## 64. Search from the Command Bar

Finding something is done from the Command Bar: a command, a place, or what was said in a chat. A screen does not add a search box of its own for anything the Command Bar can find.

Narrowing a list already on screen, as rules 29 and 36 describe, stays with the list. Content too big for the window, like a bot's history, is searched by its server and listed under its own group, after commands and places.

- **Do:** **One search,** and a bot's message is a result under Messages.
- **Don't:** **A search box in the Bots tab** that finds only that bot's chat.
- **Checked by:** review
