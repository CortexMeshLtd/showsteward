Feature: Setting up the games viewers play for points

  @screen @64/game-cards-and-settings @viewers/game-card-opens @viewers/games-cards-fit
  Scenario: The games in a new copy
    Given I have just installed ShowSteward
    When I open the Games page
    Then my settings are:
      | setting | is  |
      | Slots   | off |
      | Heist   | off |
      | Duel    | off |
      | Raffle  | off |
    And the cards sit "four in a row"
    When the Studio is 1000 by 800
    Then the cards sit "two by two"
    When the Studio is as small as it goes
    Then the cards sit "one under another"
    When I press "Heist settings"
    And I choose "Subs" for "Who can start one"
    And I go to another page and come back
    And I press "Heist settings"
    Then "Who can start one" is set to "Subs"

  @screen @viewers/game-bets-wrong-way-round @viewers/slots-pay-back-in-words @viewers/duel-is-even
  Scenario Outline: What each game gives, and bets the wrong way round
    Given I am on the Games page
    When I press "<game> settings"
    Then the page says "<words>"
    When I fill in:
      | box          | words |
      | Largest bet  | 1000  |
      | Smallest bet | 2000  |
    And I press the key "Enter"
    Then I am told "The smallest bet can't be more than the largest."
    And the smallest bet of "<game>" is saved as "10"

    Examples:
      | game  | words                                                                                   |
      | Slots | Over many spins, players get back about 95 of every 100 Coins they bet.                 |
      | Heist | In a crew of 6, about 3 get away                                                        |
      | Duel  | Even: each has a 1 in 2 chance. Both put in the same amount, and the winner takes both. |

  @screen @viewers/heist-settings-in-words @viewers/slots-chances-too-many
  Scenario: Chances, put into words
    Given I am on the Games page
    When I press "Heist settings"
    And I type "3" in "Out of 10, crew of 5 to 9"
    And I press the key "Enter"
    Then the page says "In a crew of 6, about 2 get away"
    When I type "8" in "Out of 10, crew of 5 to 9"
    And I press the key "Enter"
    Then the page says "In a crew of 6, about 5 get away"
    When I type "10" in "Out of 10, crew of 5 to 9"
    And I press the key "Enter"
    Then the page says "In a crew of 6, everyone gets away"
    When I press "Slots settings"
    And I fill in:
      | box                   | words |
      | Jackpot chance        | 2     |
      | Three the same chance | 2     |
      | Two the same chance   | 2     |
    And I press the key "Enter"
    Then I am told "These chances add up to more than every spin. Make one of them less likely."

  @screen @64/what-games-say @viewers/game-own-line-stays
  Scenario: Another set of lines for the heist, and my own line stays
    Given I am on the Games page
    When I press "Heist settings"
    And I choose "A dungeon raid" for "Ready-made lines"
    Then "Someone starts it" says "{user} is gathering a party for the dungeon!"
    When I type "To the vault!" in "Someone starts it"
    And I choose "A bakery robbery" for "Ready-made lines"
    Then "Someone starts it" says "To the vault!"
    And "Everyone got away" says "Not a crumb left behind!"

  @core @viewers/game-word-taken @viewers/games-kept-after-restart
  Scenario: A game whose command I already have, and my games after a restart
    Given I have the command "!slots"
    When I turn on "Slots"
    Then I am told "Slots: !slots is already used by the command !slots. Rename or switch that off first."
    And "Slots" is off
    When I delete the command "!slots"
    And I change the game "Slots" to have:
      | what         | is  |
      | Switched     | on  |
      | Smallest bet | 20  |
      | Largest bet  | 200 |
    And ShowSteward restarts
    Then the game "Slots" has:
      | what         | is  |
      | Switched     | on  |
      | Smallest bet | 20  |
      | Largest bet  | 200 |
