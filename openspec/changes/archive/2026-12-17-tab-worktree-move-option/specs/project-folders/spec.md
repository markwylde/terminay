## ADDED Requirements

### Requirement: A tab can opt out of moving to a worktree it creates

Each terminal tab SHALL carry a **Move tab to worktree it creates** switch, offered in that tab's Edit terminal tab window and on by default. It SHALL be stored with the tab in server-owned workspace state and SHALL travel with the tab when it moves between folders, projects or windows. A tab that is not a terminal SHALL NOT show the switch, and the server SHALL refuse to store it on one.

With the switch off, a worktree created by that terminal SHALL still get its folder and SHALL still be attributed to that terminal, but the server SHALL neither move the terminal nor record an offer to move it, whatever the **Move terminals into new worktree folders** setting says. With the switch on, that setting SHALL decide between moving the terminal and offering the move. Changing the switch SHALL affect worktrees that appear afterwards only, and SHALL NOT limit any folder move a user makes.

#### Scenario: Default

- **WHEN** a user opens Edit terminal tab for a tab whose switch has never been changed
- **THEN** **Move tab to worktree it creates** is on

#### Scenario: A tab with the switch off creates a worktree

- **WHEN** a user turns the switch off for a General terminal, saves, and something in that terminal runs `git worktree add`
- **THEN** the worktree's folder appears with no terminals and no offer, and the terminal stays in General with a tag naming the worktree

#### Scenario: A tab outside General stays in its folder

- **WHEN** a terminal in a folder other than General has the switch off and creates a worktree
- **THEN** the terminal stays in the folder it was in

#### Scenario: Other tabs still move

- **WHEN** one terminal has the switch off and another terminal, whose switch is on, creates a worktree with the server setting on
- **THEN** the other terminal moves into the new worktree's folder

#### Scenario: The server setting is off as well

- **WHEN** the server setting is off and a terminal whose switch is off creates a worktree
- **THEN** the worktree's folder appears without an offer and the terminal stays where it is

#### Scenario: Turning the switch back on

- **WHEN** a user turns the switch back on after that terminal created a worktree with it off
- **THEN** the terminal stays where it is, and moves into the folder of the next worktree it creates

#### Scenario: Turning the switch off changes nothing already done

- **WHEN** a user turns the switch off for a terminal that was moved into a linked folder, or that a folder already offers to move
- **THEN** the terminal stays where it is and the offer stays until it is answered

#### Scenario: Cancelling the window

- **WHEN** a user changes the switch and chooses Cancel
- **THEN** the tab keeps the choice it had

#### Scenario: Another device

- **WHEN** a user turns the switch off on one device and opens Edit terminal tab for that tab on another
- **THEN** the switch is off there

#### Scenario: A file or folder tab

- **WHEN** a user opens the editor of a file tab or a folder tab, changes its name, and saves
- **THEN** the switch is not shown and the new name is saved

#### Scenario: The choice is kept

- **WHEN** a terminal whose switch is off is moved to another folder or project, or the server restarts
- **THEN** its switch is still off

#### Scenario: Moving the tab by hand

- **WHEN** a user moves a terminal whose switch is off into a worktree's folder
- **THEN** it moves as any terminal does

## MODIFIED Requirements

### Requirement: A terminal that creates a worktree moves into its folder

The terminal that created a worktree SHALL be the terminal of the project in whose process tree the Git command that registered the worktree ran. The server SHALL establish that from the terminal and from Git alone; it SHALL NOT depend on which agent, if any, is running in the terminal, and SHALL behave the same for an agent, a script, and a person typing the command. With the **Move terminals into new worktree folders** setting on, and unless that terminal's tab has opted out of moving, the server SHALL move that terminal into the worktree's folder as an ordinary folder move. A device on which that terminal was focused SHALL select the new folder and keep the terminal focused. The move SHALL be presented by the tree alone: no notice, banner, or prompt SHALL announce it. A user SHALL be able to move the terminal back by an ordinary folder move, and Terminay SHALL NOT move that terminal into that folder again on its own. When the command did not run in a terminal of the project, or the server cannot establish which terminal ran it, no terminal SHALL be moved. A worktree that already existed when the project was opened SHALL NOT cause any terminal to move.

#### Scenario: An agent creates a worktree

- **WHEN** an agent in a General terminal runs `git worktree add`
- **THEN** a linked folder for the worktree appears, that terminal is in it, the device that was looking at the terminal is still looking at it, and no notice is shown

#### Scenario: A person creates a worktree

- **WHEN** a user types `git worktree add` at the shell prompt of a General terminal
- **THEN** the same terminal is moved into the worktree's folder, with no notice

#### Scenario: Moving the terminal back

- **WHEN** the user drags that terminal's row onto General
- **THEN** the terminal is back in General, the linked folder remains with no terminals, and the terminal is not moved again

#### Scenario: Created outside the project's terminals

- **WHEN** a worktree is added from a shell that is not a terminal of the project
- **THEN** its folder appears with no terminals and no terminal moves

#### Scenario: Another terminal is sitting in the worktree

- **WHEN** one terminal creates a worktree while a second terminal's shell has changed directory into the new worktree's path
- **THEN** only the terminal that ran the command moves

### Requirement: Offering the move instead of making it

With the **Move terminals into new worktree folders** setting off, the server SHALL still create the worktree's folder and, unless that terminal's tab has opted out of moving, SHALL record an offer on it naming the terminal that created the worktree, in place of moving the terminal. Every device SHALL present that offer beneath the folder with **Move it here** and **Not now**. Accepting SHALL move the terminal as an ordinary folder move; declining SHALL clear the offer for every device. A terminal that created a worktree and is not in that worktree's folder SHALL show the worktree's name as a tag on its tree row.

#### Scenario: Setting off

- **WHEN** the setting is off and an agent in a General terminal creates a worktree
- **THEN** the linked folder appears with an offer naming that terminal, the terminal stays in General with a tag naming the worktree, and nothing else moves

#### Scenario: Accepting the offer

- **WHEN** the user chooses Move it here
- **THEN** the terminal is in the linked folder and the offer is gone on every device

#### Scenario: Declining the offer

- **WHEN** the user chooses Not now
- **THEN** the offer is gone on every device and the terminal stays in General with its tag
