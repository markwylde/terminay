# States and words

Status, loading, empty, errors, offline, and how things are written.

## 39. Use one set of status words

Agents, bots, runs, checks and servers share eight words. Shape and colour repeat the word.

**Working** includes starting. **Needs you** includes blocked and waiting for input. **Done** covers success; anything else is **Failed** or **Stopped**.

- **Do:** **Eight words, eight marks,** everywhere.
- **Don't:** **Six words for three states,** and one colour.
- **Checked by:** component

## 40. Keep the page while it loads

Show nothing for 300ms. After that, show the header and placeholder rows on the same lines as the real ones. After 10 seconds, say what is being waited for.

- **Do:** **The header works already,** and nothing moves when rows arrive.
- **Don't:** **A blank page and a spinner.** Back is gone and everything jumps.
- **Checked by:** component

## 41. Say what is empty, and what to do

One sentence on the ruler, then one action. “No triggers yet.” when there are none, “No triggers match.” when a filter hid them.

On a launch page (rule 20) the sentence is the first line of its card, and the starts are rows in that card, each with its shortcut as a `Shortcut`. None is a filled button.

- **Do:** **What, why, and the button.**
- **Don't:** **A centred paragraph** and no button.
- **Checked by:** review

## 42. Open the first item, or show one empty page

From 600px a list opens the item you last had, or its first. If the list is empty, the whole page says so and there are no panes.

- **Do:** **Memory index is open** before you press anything.
- **Don't:** **A whole pane** to say nothing is selected.
- **Checked by:** component

## 43. Put an error beside its cause

Say what happened, what is safe, and what to do, in plain words. The technical text is one press away and can be copied.

A field error goes under the field, a page problem under its header, and one that needs you elsewhere becomes a notification.

- **Do:** **Cause, reassurance and the next step.** Browse files still works.
- **Don't:** **Raw, floating and gone in five seconds.**
- **Checked by:** review

## 44. Keep showing what you have when offline

Leave the last content in place and say when it is from. Actions that need the server are dimmed with that reason. It reconnects on its own.

- **Do:** **Still readable,** and honest about its age.
- **Don't:** **Everything you were reading is gone.**
- **Checked by:** test
- **Product behaviour:** specified by its own OpenSpec capability

## 45. Write sizes and times one way

- Sizes: 512 B, 1.4 KB, 38 MB. 1 KB is 1,024 bytes.
- Past: now, 4m, 13h, 6d ago, then 12 Oct, or 12 Oct 2025 in another year.
- Next: Today 06:00, Mon 09:00, then 1 Dec 08:00.
- How long: 42s, 4m 12s, 1h 20m.

Times are in your device's zone. A schedule that runs in another zone names it: 06:00 UTC. The full date and time is in the detail.

- **Do:** **Easy to compare** down the list.
- **Don't:** **Four files, four styles.**
- **Checked by:** lint

## 46. Choose the verb by what happens

- **Delete:** it is gone.
- **Remove:** it leaves this list and still exists.
- **Stop:** it stops running and stays here.
- **Close:** it goes out of view.

Closing a terminal that is running something asks first. Labels use sentence case and no full stop. Text spells it “colour”.

- **Do:** **One verb, one outcome.**
- **Don't:** **Does Delete Server** wipe a machine or forget an address?
- **Checked by:** review

## 47. Cut text where it matters least

Titles stay on one line and end in an ellipsis. Paths lose their start, so the file name stays. Reasons and errors always wrap. A notification is the exception: it opens from **More** (rule 65).

- **Do:** **The file name and the whole reason** survive.
- **Don't:** **Two identical paths** and half an error.
- **Checked by:** component
