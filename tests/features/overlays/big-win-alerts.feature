Feature: Alerts for big wins in the viewer games

  @screen @65/big-win-alerts-listed @65/games-off-grey-alerts
  Scenario Outline: The Alerts page has the big wins, greyed while their game is off
    Given I have just installed ShowSteward
    And the viewer game "Slots" is <slots>
    And the viewer game "Heist" is <heist>
    When I open the Alerts page
    Then the page says:
      | words                                       |
      | Someone hits the top prize at slots         |
      | A heist crew takes home 5,000 Coins or more |
    And these say:
      | what          | switched | greyed, as  |
      | Slots jackpot | on       | <slots row> |
      | Big heist     | on       | <heist row> |

    Examples:
      | slots | heist | slots row    | heist row        |
      | off   | off   | Slots is off | The heist is off |
      | on    | off   |              | The heist is off |
      | off   | on    | Slots is off |                  |
      | on    | on    |              |                  |

  @core @65/test-big-wins
  Scenario Outline: Test an alert for a big win, in its own game's currency
    Given the theme "Marquee" is on stream
    And my viewer points are called "Coins"
    And I have the currency "Gems"
    And the viewer game "Heist" is played in "<currency>"
    When I send a test <alert>
    Then the animation "Big win" plays
    And viewers can hear "Coin drop"
    And viewers see "<big line>"
    And viewers see "<name or amount>"
    And viewers see "<small line>"
    And nobody's Coins change

    Examples:
      | alert         | currency | big line  | name or amount | small line                                 |
      | slots jackpot | Coins    | JACKPOT!  | Kettle_Kat     | won 1,000 Coins on a bet of 50             |
      | slots jackpot | Gems     | JACKPOT!  | Kettle_Kat     | won 1,000 Coins on a bet of 50             |
      | big heist     | Coins    | Big heist | 6,400 Coins    | 3 got away: alexplays, mossy_owl, Rookwood |
      | big heist     | Gems     | Big heist | 6,400 Gems     | 3 got away: alexplays, mossy_owl, Rookwood |

  @screen @65/big-heist-only-for
  Scenario: Change how big a heist has to be for its alert
    Given the big heist alert has:
      | what      | is   |
      | Only from | 5000 |
    And I have the big heist alert open
    When I type "50" in "Only from"
    And I press the key "Tab"
    Then the page says "Only from: enter the Coins taken home as a whole number, 100 or more, using digits only."
    When I open the Alerts page
    Then I am asked "Your changes to the Big heist alert aren't saved"
    When I answer "Leave anyway"
    And I open the big heist alert
    Then "Only from" has the words "5000"
    When I type "100" in "Only from"
    And I go to another page and come back
    Then "Only from" has the words "100"
    When I type "8000" in "Only from"
    And I go to another page and come back
    Then "Only from" has the words "8000"

  @core @overlays/which-heists-have-an-alert
  Scenario: Only a big enough heist has an alert, and each is said in chat once
    Given I am live
    And my viewer points are called "Coins"
    And the viewer game "Heist" is on
    And the viewer game "Heist" has:
      | what                   | is |
      | Minutes between heists | 0  |
      | Times what they put in | 1  |
    And the big heist alert has:
      | what      | is   |
      | Only from | 5000 |
    When the heist ends with:
      | who        | takes home |
      | Kettle_Kat | 4999       |
      | Rookwood   | caught     |
    And 10 seconds pass
    Then ShowSteward says "Kettle_Kat (4,999) got away with 4,999 Coins! Off in the getaway van. Caught by the guards: Rookwood." in chat
    And Kettle_Kat's big heist alert doesn't play
    When the heist ends with:
      | who        | takes home |
      | Kettle_Kat | 5000       |
      | Rookwood   | caught     |
    Then ShowSteward says "Kettle_Kat (5,000) got away with 5,000 Coins! Off in the getaway van. Caught by the guards: Rookwood." in chat
    And Kettle_Kat's big heist alert doesn't play
    When 10 seconds pass
    Then Kettle_Kat's big heist alert plays
    When the heist ends with:
      | who        | takes home |
      | Kettle_Kat | 3000       |
      | SubSam     | 2000       |
      | VipVera    | 1400       |
      | Rookwood   | caught     |
    And 10 seconds pass
    Then Activity says "Kettle_Kat's heist took home 6,400 Coins · 3 got away"

  @core @overlays/slots-jackpot-has-an-alert @65/real-big-wins
  Scenario: Only the jackpot at slots has an alert
    Given I am live
    And the viewer game "Slots" is on
    And these people have Coins:
      | who        | has |
      | SubSam     | 500 |
      | Rookwood   | 500 |
      | Kettle_Kat | 500 |
    When SubSam plays the slots for 50 Coins and gets "nothing"
    And Rookwood plays the slots for 50 Coins and gets "three of a kind"
    Then no alert plays
    When Kettle_Kat plays the slots for 50 Coins and gets "three 7s"
    Then Kettle_Kat's slots jackpot alert plays
    And Activity says "Kettle_Kat hit the slots jackpot: 1,000 Coins on a bet of 50"
