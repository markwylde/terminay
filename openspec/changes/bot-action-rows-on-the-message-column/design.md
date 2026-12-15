## Context

Chat (`.bots-tx--chat`) lays each message out as a row: a 28px mark
(`--bots-mark`, set on each `.bots-msg`), a 12px gap, then the message column.
Rows bleed to the pane's edges with `--bots-row-inset` and carry 8px vertical
padding; the transcript puts 4px between rows, so two messages' text is 20px
apart.

`BotActionGroup` renders `.bots-actions` as a sibling of those rows. Only Chat
and the thread panel produce action items, and both render `.bots-tx--chat`;
Sessions shows tools and thoughts, never action rows. The group's rule,
`margin: -10px 0 0 34px`, dates from the 22px mark and the older 18px gap.
Each row also shifts 6px left (`margin-left: -6px; padding: 0 6px`) so its
hover fill has room while its content stays on the 34px line.

Measured on main at 390px: message text at 56px, action icons and Show 1
earlier action at 50px; the group's box starts 6px inside the tinted request
row (4px gap − 10px), its first line 2px under the thread bar, and it ends
4px above the next row, whose padding puts the reply's header 12px below the
last action. Desktop has the same 6px offset.

## Goals / Non-Goals

**Goals:**
- Action rows and Show N earlier actions start on the message text line in Chat and the thread panel, at every width, collapsed or expanded.
- The group spaced exactly as a message row: 4px gap and 8px padding.
- Desktop aligned as well (it had the same offset).

**Non-Goals:**
- Changing the rows' content, grouping, folding, or the hover bleed.
- Moving action rows inside a message's DOM row.

## Decisions

- **One column measure for Chat.** `.bots-tx--chat` defines `--bots-mark: 28px`
  and `--bots-col-gap: 12px`. Message rows use them for their mark and gap; the
  action group's left margin and the thread pin's left padding are
  `calc(var(--bots-mark, 28px) + var(--bots-col-gap, 12px))` (plus the row
  inset for the pin); the fallbacks keep the declaration valid if a group is
  ever drawn outside a chat transcript. Alternative: hard-code 40px. Rejected: it drifted once already.
- **Pad the group like a row.** `.bots-actions` gets `padding: 8px 0` and no
  negative margin. Its box sits on the transcript's 4px gap like a message,
  so its first line is 12px under a tinted edge and 20px from neighbouring
  text, the same rhythm as between two messages. Alternative: margin 0 with no
  padding. Rejected: rows would sit 4px under a tint and 12px above the next
  header, tighter than any other row.
- **Change the base rule.** Since only Chat transcripts show action groups,
  `.bots-actions` itself changes; no Sessions override is kept.

No security or architectural boundary is crossed: the change is renderer CSS.

## Risks / Trade-offs

- [The thread panel also renders action groups] → it uses `.bots-tx--chat`
  with the same marks, so it gains the same alignment; intended.
- [Touch `hover: none` raises `--bots-head-h`] → it changes only the head
  line's height, not the mark or column gap, so alignment is pointer-independent.
- [Unread thread pin between a request and its group] → the pin keeps its own
  rule (pulled 4px up into the request's tint); the group's padding still
  separates it.
