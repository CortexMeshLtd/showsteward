Feature: Command groups

  @screen @77/new-command-group
  Scenario: I put a command in a new group, and look after the group from it
    Given I have these commands:
      | name     |
      | !hello   |
      | !raidmsg |
    And I am on the Commands page
    When I choose "New group" in the menu of "New command"
    And I type "Raid tools" in "Name"
    And I choose "Mods" for "Who can use them"
    And I set "s for everyone" to "30"
    And I turn on "!raidmsg"
    And I press "Save"
    Then the list has:
      | Command        | Who can use it | Cooldown     |
      | Raid tools     | mods           | 30 s         |
      | !raidmsg       | mods (group)   | 30 s (group) |
      | Not in a group |                |              |
      | !commands      | Everyone       | 30 s         |
      | !hello         | Everyone       | None         |
    And "Raid tools" says "1 command"
    When I open the command "!raidmsg"
    Then "When it runs" says "Mods · 30 s cooldown · free · in the group Raid tools"
    When I open "When it runs"
    And I press "Group settings"
    Then "Raid tools" opens
    When I press "Delete the group"
    Then I am asked "Delete the group Raid tools?"
    And the page says 'Its 1 command stays, with who can use it and its cooldown as they are now, in "Not in a group".'

  @screen @commands/own-cooldown-in-a-group
  Scenario: A command in a group has a cooldown of its own, and the group goes off
    Given I have the command group "Raid tools", with:
      | what             | is       |
      | Who can use them | Everyone |
      | Cooldown         | 30       |
      | Commands in it   | !raidmsg |
    And I have the command "!raidmsg" open
    When I open "When it runs"
    And I turn off "Use the group's: 30 s"
    And I set "s for everyone" to "5"
    And I press "When it runs"
    Then "When it runs" says "Everyone · 5 s cooldown, none each · free · in the group Raid tools"
    When I open the Commands page
    Then the list has:
      | Command        | Who can use it   | Cooldown |
      | Raid tools     | Everyone         | 30 s     |
      | !raidmsg       | Everyone (group) | 5 s      |
      | Not in a group |                  |          |
      | !commands      | Everyone         | 30 s     |
    When I turn off "Raid tools"
    Then "Raid tools" says "Off: none of its commands run"
    And "!raidmsg" is dimmed
    And "!raidmsg" is on

  @screen @mac @commands/group-name-at-every-width
  Scenario: A group's name shows whole, however wide the Studio is
    Given I have the command group "Raid tools", with:
      | what           | is       |
      | Commands in it | !raidmsg |
    And I am on the Commands page
    When I turn off "Raid tools"
    Then I see the whole of "Raid tools"
    And each row of the list goes right across it
    When the Studio is 1920 by 1080
    Then I see the whole of "Raid tools"
    And each row of the list goes right across it
    When the Studio is 1000 by 700
    Then I see the whole of "Raid tools"
    And each row of the list goes right across it
    When the Studio is as small as it goes
    Then I see the whole of "Raid tools"
    And each row of the list goes right across it

  @core @77/group-switched-off
  Scenario: A group decides who can use its commands, and whether they run at all, by my hotkey too
    Given I have these commands:
      | name     | replies | cooldown | hotkey           | switched |
      | !raidmsg | Raid!   | 0        | Ctrl + Shift + R | on       |
      | !old     | Old     | 0        |                  | off      |
    And I have the command group "Raid tools", with:
      | what             | is             |
      | Who can use them | Mods           |
      | Commands in it   | !raidmsg, !old |
    When Kettle_Kat says "!raidmsg" in chat
    Then nothing is said in chat
    When ModMina says "!raidmsg" in chat
    Then ShowSteward says "Raid!" in chat
    When I turn off the command group "Raid tools"
    And ModMina says "!raidmsg" in chat
    And I use the hotkey "Ctrl + Shift + R"
    Then nothing is said in chat
    And the command "!raidmsg" is on
    When I turn on the command group "Raid tools"
    And I use the hotkey "Ctrl + Shift + R"
    Then ShowSteward says "Raid!" in chat
    When ModMina says "!old" in chat
    And ModMina says "!raidmsg" in chat
    Then ShowSteward answers 1 time
    And the command "!old" is off

  @core @commands/group-off-is-not-listed
  Scenario: !commands leaves out the commands of a group that is off
    Given I have these commands:
      | name     |
      | !hello   |
      | !raidmsg |
    And I have the command group "Raid tools", with:
      | what           | is       |
      | Commands in it | !raidmsg |
    When I turn off the command group "Raid tools"
    And Kettle_Kat says "!commands" in chat
    Then ShowSteward says "Commands: !hello" in chat

  @core @77/group-changed-and-deleted
  Scenario: A command's own cooldown stays when its group changes, and goes on without it
    Given I have the command group "Raid tools", with:
      | what             | is       |
      | Who can use them | Mods     |
      | Cooldown         | 30       |
      | Commands in it   | !raidmsg |
    And I have the command "!raidmsg", with:
      | what     | is |
      | Cooldown | 5  |
    When I change the command group "Raid tools" to have:
      | what             | is       |
      | Who can use them | Everyone |
      | Cooldown         | 60       |
    Then the command "!raidmsg" has:
      | what           | is       |
      | Who can use it | Everyone |
      | Cooldown       | 5        |
    When I delete the command group "Raid tools"
    Then the command "!raidmsg" has:
      | what           | is       |
      | Who can use it | Everyone |
      | Cooldown       | 5        |

  @core @commands/groups-that-are-refused
  Scenario Outline: A group that can't be made is refused
    Given I have the command group "Raid tools"
    When I make the command group "<name>"
    Then I am told "<why>"

    Examples:
      | name       | why                                         |
      | raid TOOLS | There is already a group called Raid tools. |
      |            | Give the group a name.                      |

  @core @commands/groups-go-with-my-set-up
  Scenario: Groups come across in a set-up file
    Given I have the command group "Raid tools", with:
      | what           | is       |
      | On             | off      |
      | Commands in it | !raidmsg |
    When I bring in my set-up file on another computer
    Then the command group "Raid tools" has:
      | what           | is       |
      | On             | off      |
      | Commands in it | !raidmsg |
