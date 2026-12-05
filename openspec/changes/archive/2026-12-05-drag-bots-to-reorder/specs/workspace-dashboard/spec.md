## ADDED Requirements

### Requirement: Dragging bots in the Home sidebar

The user SHALL be able to reorder the bots in Home's sidebar by dragging a bot
row with a mouse or pen. While dragged, the row SHALL follow the pointer and the
other rows SHALL step aside. Releasing it in a new place SHALL show the new
order at once and save it on the bot's server. Escape or a lost pointer SHALL
put the row back and save nothing. A press released before the drag threshold
SHALL open the bot, and the click that ends a drag SHALL NOT.

#### Scenario: Dragging a bot to a new place

- **WHEN** the sidebar lists Ada, Bea and Cal and the user drags Cal above Ada and releases it
- **THEN** the sidebar lists Cal, Ada and Bea, Cal's tab does not open, and the order is the same after the window reloads

#### Scenario: Escape cancels a drag

- **WHEN** the user is dragging Cal above Ada and presses Escape
- **THEN** the sidebar lists Ada, Bea and Cal, nothing is saved, and the next press on a bot row opens that bot

#### Scenario: A press without a drag opens the bot

- **WHEN** the user presses and releases Bea's row without moving it
- **THEN** Bea's tab opens and the order is unchanged

### Requirement: Moving bots in the Home sidebar with the keyboard

With a bot row focused, Alt+Arrow Up and Alt+Arrow Down SHALL move that bot one
place earlier or later among its server's bots, save the new order, keep focus
on the moved row, and make a polite announcement of the bot's new position.
Arrow keys without Alt SHALL NOT reorder. Moving the first bot earlier or the
last bot later SHALL do nothing. Several moves in quick succession SHALL all
apply, and the order saved last SHALL be the one the user ended on.

#### Scenario: Moving a bot with the keyboard

- **WHEN** Ada's row has focus in a sidebar listing Ada, Bea and Cal and the user presses Alt+Arrow Down
- **THEN** the sidebar lists Bea, Ada and Cal, Ada's row keeps focus, and the announcement says Ada moved to position 2 of 3

#### Scenario: Two quick moves both apply

- **WHEN** Ada's row has focus in a sidebar listing Ada, Bea and Cal and the user presses Alt+Arrow Down twice quickly
- **THEN** the sidebar lists Bea, Cal and Ada, and does again after the window reloads

#### Scenario: Moving past the end does nothing

- **WHEN** Cal is the last bot and the user presses Alt+Arrow Down on Cal's row
- **THEN** the order is unchanged and nothing is saved

### Requirement: Bot reordering in the Home sidebar stays within a server

A bot SHALL land only among the bots of its own server: a drop beyond the first
or last of them SHALL place it first or last. Reordering SHALL be offered only
for a server that offers it; that server's rows SHALL otherwise open the bot as
before and follow name order. When the server refuses a new order, the sidebar
SHALL show the server's order again and say, beside the Bots list, that the
bots could not be reordered. The message SHALL clear when a later reorder
succeeds.

#### Scenario: Bots stay with their server

- **WHEN** two servers are attached and the user drags a bot of the first server below the second server's bots
- **THEN** the bot lands last among the first server's bots

#### Scenario: A refused reorder is put back

- **WHEN** the user drops a bot in a new place and the server refuses the order
- **THEN** the sidebar shows the server's order and says the bots could not be reordered
