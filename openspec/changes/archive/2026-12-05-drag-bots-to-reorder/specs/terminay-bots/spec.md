## ADDED Requirements

### Requirement: Bot order

A server SHALL keep an order for its bots and SHALL list them in that order. A
new bot SHALL be placed last. Every other change to a bot, including editing
it, enabling or disabling it, and changing its triggers, environment, memories
or sign-in, SHALL keep its place. Deleting a bot SHALL remove it from the order
and keep the others in their order.

#### Scenario: A new bot is placed last

- **WHEN** a server lists bots Ada, Bea and Cal in that order and the user creates Dot
- **THEN** the server lists Ada, Bea, Cal and Dot

#### Scenario: Editing a bot keeps its place

- **WHEN** a server lists Ada, Bea and Cal and the user renames Ada to Zed
- **THEN** the server lists Zed, Bea and Cal

#### Scenario: Disabling a bot keeps its place

- **WHEN** a server lists Ada, Bea and Cal and the user disables Ada
- **THEN** the server lists Ada, Bea and Cal

#### Scenario: Deleting a bot keeps the others in order

- **WHEN** a server lists Ada, Bea and Cal and the user deletes Bea
- **THEN** the server lists Ada and Cal

### Requirement: Reordering bots

A client with authority to change a server's bots SHALL be able to reorder them
by sending the complete list of that server's bot ids in the new order. The
server SHALL store that order durably, so it survives a restart, and SHALL tell
every client that may watch the server's bots that the order changed. A list in
the current order SHALL be accepted and change nothing. A server that offers
reordering SHALL advertise the `bots.order.v1` capability.

#### Scenario: Reordering is saved

- **WHEN** a server lists Ada, Bea and Cal and the user reorders them to Cal, Ada and Bea
- **THEN** the server lists Cal, Ada and Bea, and still does after it restarts

#### Scenario: Every client sees the new order

- **WHEN** two clients show a server's bots and one reorders them
- **THEN** the other client shows the new order without reloading

#### Scenario: A reorder in the current order changes nothing

- **WHEN** a client sends the bots in the order the server already lists them
- **THEN** the server accepts it and announces no change

### Requirement: Refused reorders

The server SHALL refuse a reorder that is not a list of bot ids as invalid, and
with a conflict one that names an unknown bot, names a bot twice, or leaves out
a bot. A client without authority to change the server's bots SHALL be refused
and SHALL NOT learn of reorders. A refused reorder SHALL leave the order
unchanged.

#### Scenario: A reorder that does not match the server's bots is refused

- **WHEN** a client sends a reorder that leaves out a bot created since it last read the list, or names a bot twice
- **THEN** the server refuses it with a conflict and its order is unchanged

#### Scenario: A client bound to a project cannot reorder bots

- **WHEN** a client whose authorization is bound to a project sends a reorder
- **THEN** the server refuses it and the order is unchanged

### Requirement: Bot lists follow the server's order

Home's sidebar, the Bots section and the Bots page on a phone SHALL show each
server's bots in that server's order. When bots from several servers are listed
together, each server's bots SHALL stay together. A filter or search SHALL hide
bots without changing the order of the rest. For a server that does not offer
reordering, these lists SHALL show its bots by name.

#### Scenario: The Bots section follows the order

- **WHEN** a server lists Cal, Ada and Bea and the user opens the Bots section
- **THEN** the cards show Cal, Ada and Bea in that order

#### Scenario: A filter keeps the order

- **WHEN** a server lists Cal, Ada and Bea, Ada is stopped, and the user filters the Bots section to working bots
- **THEN** the cards show Cal and Bea in that order

#### Scenario: Bots from two servers stay together

- **WHEN** two servers are attached, the first lists Cal and Ada and the second lists Bea
- **THEN** the sidebar lists Cal and Ada together in that order, and Bea with the second server's bots

### Requirement: Ranked bot lists break ties by the server's order

A list that ranks bots, such as the Home overview's Bots widget by activity or
the mention picker by how well a name matches, SHALL order bots of equal rank
by the server's order.

#### Scenario: Equal activity keeps the order on the Home overview

- **WHEN** a server lists Cal, Ada and Bea and all three are idle
- **THEN** the Home overview's Bots widget shows Cal, Ada and Bea in that order
