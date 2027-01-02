Feature: Making a wheel of my own choices, and keeping it

  @screen @58/page-and-new-wheel @58/choices-and-shares
  Scenario: My first wheel, from two choices to a list of five
    Given I have no wheels
    When I open the Wheels page
    Then the page says "No wheels yet"
    And the page says "A wheel spins on stream and lands on one of your choices"
    When I press "New wheel"
    Then the page has these settings:
      | setting            | is    |
      | Name of this wheel | Wheel |
      | Choice 1           | Yes   |
      | Choice 2           | No    |
    When I fill in:
      | box                | words        |
      | Name of this wheel | Forfeits     |
      | Choice 1           | No armour    |
      | Choice 2           | No sprinting |
    And I open the Wheels page
    Then "Forfeits" says "2 choices"
    When I open the wheel "Forfeits"
    And I paste this list into the wheel:
      | line                |
      | 1. Swap keys        |
      | - One heart         |
      |                     |
      | Speak like a pirate |
      | speak like a pirate |
    And I press "Add 3 choices"
    And I press "More likely: Speak like a pirate"
    Then the page has these settings:
      | setting  | is                  |
      | Choice 1 | No armour           |
      | Choice 2 | No sprinting        |
      | Choice 3 | Swap keys           |
      | Choice 4 | One heart           |
      | Choice 5 | Speak like a pirate |
    And the list "On the wheel" has:
      | shares   | chance |
      | 1 share  | 17%    |
      | 1 share  | 17%    |
      | 1 share  | 17%    |
      | 1 share  | 17%    |
      | 2 shares | 33%    |
    And "As viewers see it" says "No armour · No sprinting · Swap keys · One heart · Speak like a pirate"

  @screen @viewers/wheel-fewest-and-most
  Scenario: The fewest and the most a wheel can have
    Given I have these wheels:
      | name    | choices |
      | Big     | 48      |
      | Small   | 2       |
      | 28 more | 2       |
    When I open the Wheels page
    Then I can't press "New wheel", as "You can have 30 wheels. Delete one first."
    When I open the wheel "Small"
    Then I can't press "Remove Choice 1", as "A wheel needs at least 2 choices"
    When I open the wheel "Big"
    And I paste this list into the wheel:
      | line        |
      | Swap keys   |
      | One heart   |
      | No jumping  |
      | No map      |
      | Upside down |
    Then I am told "A wheel can have 50 choices, so the last 3 are left out."
    When I press "Add 2 choices"
    Then I can't press "Add a choice", as "A wheel can have 50 choices"

  @screen @viewers/wheel-words-needed
  Scenario: Words a wheel can't be without, and a name it can't have
    Given I have these wheels:
      | name      | choices                 |
      | Forfeits  | No armour, No sprinting |
      | Next game | Minecraft, Terraria     |
    When I open the wheel "Forfeits"
    And I type "" in "Name of this wheel"
    Then I am told "Give it a name."
    When I type "" in "Choice 1"
    Then "Name of this wheel" has the words "Forfeits"
    And I am told "A choice needs words."
    When I press the key "Tab"
    Then "Choice 1" has the words "No armour"
    When I type "Next game" in "Name of this wheel"
    And I press the key "Tab"
    Then I am told 'There is already a wheel called "Next game".'
    When I press "Undo it"
    Then "Name of this wheel" has the words "Forfeits"
    And the wheel "Forfeits" is as I left it

  @screen @viewers/half-typed-goes-back
  Scenario Outline: Words I take away a letter at a time
    Given I have the <thing> "Forfeits" open
    When I take away "<box>" a letter at a time
    Then I am told "<why>"
    When I press the key "Tab"
    Then the <thing> "Forfeits" is as I left it

    Examples:
      | thing    | box                   | why                   |
      | wheel    | Name of this wheel    | Give it a name.       |
      | wheel    | Choice 1              | A choice needs words. |
      | giveaway | Name of this giveaway | Give it a name.       |
      | giveaway | Prize                 | Write the prize.      |

  @screen @viewers/wheel-command-not-a-word
  Scenario Outline: A command and a line in chat that can't be used
    Given I have the wheel "Forfeits" open
    When I press "Change" on "<setting>"
    And I type "<typed>" in "<box>"
    Then I am told "<why>"
    And I can't press "Done"
    And the wheel "Forfeits" is as I left it

    Examples:
      | setting        | box                                 | typed     | why                                                                        |
      | A command      | What viewers type                   | spin it   | Use letters, digits or _ with no spaces, such as spin.                     |
      | Say it in chat | What ShowSteward says when it lands | /me spins | It can't start with / or . because Twitch would take it as a chat command. |

  @core @viewers/wheel-lands-by-shares
  Scenario: A choice with more shares comes up more often
    Given I have the wheel "Forfeits", with:
      | what    | is                      |
      | Choices | No armour, No sprinting |
      | Shares  | 3, 1                    |
    When the wheel "Forfeits" spins 200 times
    Then "No armour" comes up more often than "No sprinting"

  @screen @58/try-a-spin
  Scenario: Trying a spin just for me
    Given I have the wheel "Forfeits" open
    And chance picks "No armour" for "Forfeits"
    When I press "Try a spin"
    Then the wheel on its page is turning
    And the page doesn't say "Landed on"
    When 6 seconds pass
    Then the page says "Landed on No armour."
    And the page says "Only here. Not on stream."
    And the wheel on its page isn't turning

  @screen @58/reduced-motion
  Scenario: Trying a spin where Windows shows less motion
    Given my computer is set to show less motion
    And I have the wheel "Forfeits" open
    And chance picks "No armour" for "Forfeits"
    When I press "Try a spin"
    Then the page says "Landed on No armour."
    And the wheel on its page isn't turning

  @core @viewers/wheel-try-stays-private
  Scenario: A spin I try stays off the stream
    Given "Wheel" is in the layout on air
    And I have the wheel "Forfeits", with:
      | what                                    | is |
      | Say it in chat                          | on |
      | Take that choice off until you reset it | on |
    And chance picks "No armour" for "Forfeits"
    When I try a spin of "Forfeits"
    And the wheel "Forfeits" lands on "No armour"
    Then I am told "No armour"
    And nothing shows on stream
    And nothing is said in chat
    And the wheel "Forfeits" is as I left it

  @by-hand @to-build @viewers/wheel-seen-turning @viewers/wheel-in-every-theme @viewers/wheel-read-aloud
  Scenario: Watching the wheel turn, in every theme, and hearing its page
    Given I have the wheel "Forfeits" open
    When I press "Try a spin"
    Then I see the wheel turn in its colours, slow down and stop with the pointer on the choice it names
    When I spin it on stream in each theme
    Then the wheel, its words and its result are easy to read in every one
    When I go through its page with my screen reader on
    Then I hear the name of each choice, button and switch

  @screen @58/closing-loses-nothing @viewers/wheel-changed-in-two-places @viewers/wheel-remove-undo
  Scenario: Changes made here, in another window and just before closing
    Given I have the wheel "Forfeits", with:
      | what    | is                                 |
      | Choices | No armour, No sprinting, One heart |
    When I open the wheel "Forfeits"
    And I type "Dares" in "Name of this wheel"
    And the wheel "Forfeits" is changed in another window to have:
      | what     | is        |
      | Choice 1 | Swap keys |
    Then the page has these settings:
      | setting            | is        |
      | Name of this wheel | Dares     |
      | Choice 1           | Swap keys |
    When I press "Remove" on "No sprinting"
    And I press "Undo"
    Then "Choice 2" says "No sprinting"
    When I type "Drop it" in "Choice 3"
    And I close the Studio
    And I open the wheel "Dares"
    Then "Choice 3" says "Drop it"

  @screen @viewers/wheel-changes-wait
  Scenario: Changing a wheel while ShowSteward doesn't answer
    Given I have the wheel "Forfeits" open
    When ShowSteward doesn't answer the page
    And I type "Swap keys" in "Choice 1"
    Then I am told "Your changes are saved when it is back."
    When ShowSteward answers the page again
    And I go to another page and come back
    Then "Choice 1" says "Swap keys"

  @core @58/delete-and-undo @viewers/wheel-undo-word-taken @viewers/wheel-kept-after-restart
  Scenario: My wheels after a restart, and after undoing a delete
    Given I have these wheels:
      | name      | choices                                             | A command |
      | Forfeits  | No armour (2 shares), No sprinting, One heart (off) | !spin     |
      | Next game | Minecraft, Terraria                                 | off       |
    When ShowSteward restarts
    Then the wheel "Forfeits" is as I left it
    When I delete the wheel "Forfeits"
    And I press "Undo"
    Then the wheel "Forfeits" is as I left it
    And my wheels are:
      | name      |
      | Forfeits  |
      | Next game |
    When Kettle_Kat says "!spin" in chat
    Then the wheel "Forfeits" spins 1 time
    When I delete the wheel "Forfeits"
    And I change the wheel "Next game" to have:
      | what      | is    |
      | A command | !spin |
    And I press "Undo"
    Then the wheel "Forfeits" has:
      | what      | is  |
      | A command | off |
    When Rookwood says "!spin" in chat
    Then the wheel "Next game" spins 1 time

  @screen @58/run-menu-and-off
  Scenario: A wheel I switched off, and one I deleted
    Given I have the wheel "Forfeits"
    When I open the dashboard
    And I open "Run"
    Then I can press "Spin Forfeits"
    When the wheel "Forfeits" is changed in another window to have:
      | what     | is  |
      | Switched | off |
    Then the page has no "Spin Forfeits"
    When the wheel "Forfeits" is deleted in another window
    And I open the wheel "Forfeits"
    Then the page says "That wheel has been deleted. Here are the others."
