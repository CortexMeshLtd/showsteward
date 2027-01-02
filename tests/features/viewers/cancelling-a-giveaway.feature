Feature: Cancelling a giveaway gives everything back

  @screen @viewers/giveaway-cancel-asks
  Scenario: Cancelling asks first
    Given the Giveaway panel is on my dashboard
    And the giveaway "Elden Ring key" is running, with:
      | what                 | is               |
      | Entering costs Coins | 100              |
      | Coins paid           | 200, by 2 people |
      | Redemptions          | 1                |
    When I choose "Cancel and give everything back…" in the menu of "More"
    Then I am asked 'Nobody wins. 200 Coins go back to 2 people, 1 channel point redemption is refunded on Twitch, and the line "Cancelled" is said in chat.'
    When I answer "Keep it"
    Then ShowSteward isn't asked to do anything
    When I choose "Cancel and give everything back…" in the menu of "More"
    And I answer "Cancel the giveaway"
    Then ShowSteward is asked to "Cancel the giveaway"

  @core @85/cancel-gives-back
  Scenario: Everything goes back, also after a winner was drawn
    Given the giveaway "Elden Ring key" is running, with:
      | what                 | is  |
      | Entering costs Coins | 100 |
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 100 |
      | Rookwood   | 150 |
    And chance picks "Kettle_Kat" for "the draw"
    When these people chat:
      | who        | says  |
      | Kettle_Kat | !join |
      | Rookwood   | !join |
    And I press "Draw a winner"
    And the draw lands on Kettle_Kat
    Then these people have Coins:
      | who        | has |
      | Kettle_Kat | 0   |
      | Rookwood   | 50  |
    When I press "Cancel the giveaway"
    Then these people have Coins:
      | who        | has |
      | Kettle_Kat | 100 |
      | Rookwood   | 150 |
    And ShowSteward says "The giveaway for Elden Ring key is cancelled. Anything spent to enter has been given back." in chat
    And Activity says "Giveaway cancelled: Elden Ring key · 200 Coins to 2 people · by you"
    And the giveaway history has:
      | Prize          | Winners   |
      | Elden Ring key | Cancelled |

  @core @viewers/giveaway-cancel-other-currency
  Scenario: Giving back a currency that isn't Coins
    Given Kettle_Kat has 5 Gems
    And the giveaway "Elden Ring key" is running, with:
      | what                | is |
      | Entering costs Gems | 5  |
    When Kettle_Kat says "!join" in chat
    And I press "Cancel the giveaway"
    Then Kettle_Kat has 5 Gems
    And Activity says "Giveaway cancelled: Elden Ring key · 5 Gems to 1 person · by you"

  @core @viewers/giveaway-refund-refused @viewers/giveaway-reward-deleted-with-it
  Scenario: Channel points go back, and I am told whose Twitch refused
    Given the giveaway "Elden Ring key" is running, with:
      | what                   | is                 |
      | A channel point reward | Enter the giveaway |
    When Kettle_Kat redeems "Enter the giveaway"
    And Rookwood redeems "Enter the giveaway"
    And Twitch refuses to give back Rookwood's points
    And I press "Cancel the giveaway"
    Then on Twitch, Kettle_Kat's "Enter the giveaway" is "refunded"
    And on Twitch, "Enter the giveaway" is "paused"
    And I am told "Elden Ring key is cancelled. 1 redemption couldn't be refunded: Rookwood."
    When I delete the giveaway "Elden Ring key"
    Then there is no channel reward "Enter the giveaway"

  @screen @viewers/giveaway-cancelled-panel
  Scenario Outline: The panel says what was given back
    Given the Giveaway panel is on my dashboard
    When the giveaway "Elden Ring key" is running, with:
      | what       | is        |
      | Entries    | cancelled |
      | Given back | <back>    |
    Then the Giveaway panel says "Cancelled"
    And the Giveaway panel says "<words>"

    Examples:
      | back                   | words                                                               |
      | 200 Coins, to 2 people | 200 Coins to 2 people.                                              |
      | 5 Gems, to 1 person    | 5 Gems to 1 person.                                                 |
      | nothing                | Nothing had been spent to enter, so there was nothing to give back. |

  @core @viewers/giveaway-price-other-channel
  Scenario: A price paid on another channel goes back there
    Given I signed in to Twitch as "MyChannel"
    And Kettle_Kat has 100 Coins
    And the giveaway "Elden Ring key" is running, with:
      | what                 | is  |
      | Entering costs Coins | 100 |
    When Kettle_Kat says "!join" in chat
    And I sign in to Twitch as "OtherStreamer"
    And I press "Cancel the giveaway"
    Then Kettle_Kat has 0 Coins
    When I sign in to Twitch as "MyChannel"
    Then Kettle_Kat has 100 Coins
