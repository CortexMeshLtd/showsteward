Feature: A giveaway that was open when ShowSteward closed

  @core @85/open-at-restart
  Scenario: Open again with everybody in and the time it had left
    Given Kettle_Kat has 500 Coins
    And Rookwood has 500 Coins
    And the giveaway "Elden Ring key" is running, with:
      | what                   | is                 |
      | Entering costs Coins   | 100                |
      | A channel point reward | Enter the giveaway |
      | Time left              | 3 minutes          |
    When Kettle_Kat says "!join" in chat
    And Rookwood redeems "Enter the giveaway"
    And I close ShowSteward
    Then on Twitch, "Enter the giveaway" is "paused"
    When 1 hour passes
    And I start ShowSteward
    Then the giveaway "Elden Ring key" has:
      | what      | is        |
      | Entries   | open      |
      | Entered   | 2         |
      | Time left | 3 minutes |
    And Activity says "Elden Ring key is still open: it was open when ShowSteward closed. 2 entries are kept."
    When 3 minutes pass
    Then the giveaway "Elden Ring key" is closed
    When I press "Cancel the giveaway"
    Then Kettle_Kat has 500 Coins
    And Rookwood has 500 Coins

  @screen @viewers/giveaway-panel-after-restart
  Scenario Outline: What the panel says after <a while>
    Given the Giveaway panel is on my dashboard
    And the giveaway "Elden Ring key" is running, with:
      | what    | is |
      | Entered | 1  |
    When I close ShowSteward
    And <a while> passes
    And I start ShowSteward
    Then the Giveaway panel says "<words>"
    And the Giveaway panel says "The 1 entry is kept"

    Examples:
      | a while  | words                             |
      | 1 minute | Elden Ring key is still open      |
      | 1 day    | Elden Ring key is waiting for you |

  @core @viewers/giveaway-crash
  Scenario: A crash loses nobody's price
    Given Kettle_Kat has 500 Coins
    And the giveaway "Elden Ring key" is running, with:
      | what                 | is  |
      | Entering costs Coins | 100 |
    When Kettle_Kat says "!join" in chat
    And ShowSteward crashes
    And I start ShowSteward
    Then Kettle_Kat is in the giveaway
    When I press "Cancel the giveaway"
    Then Kettle_Kat has 500 Coins

  @core @viewers/giveaway-restart-long-after
  Scenario Outline: Left open for hours after a crash, with a redemption that came meanwhile
    Given the giveaway "Elden Ring key" is running, with:
      | what                   | is                 |
      | A channel point reward | Enter the giveaway |
    And Rookwood is in the giveaway
    When ShowSteward crashes
    And Kettle_Kat redeems "Enter the giveaway"
    And <hours> hours pass
    And I start ShowSteward
    Then the giveaway "Elden Ring key" is <state>
    And Rookwood is in the giveaway
    And Kettle_Kat <in> in the giveaway
    And on Twitch, Kettle_Kat's "Enter the giveaway" is "<points>"

    Examples:
      | hours | state  | in    | points   |
      | 11    | open   | is    | waiting  |
      | 13    | closed | isn't | refunded |

  @core @viewers/giveaway-restart-mid-draw
  Scenario: Closed in the middle of a draw, and again while the winner waits
    Given I have the giveaway "Elden Ring key"
    And I ran the giveaway "Elden Ring key"
    And Kettle_Kat and Rookwood are in the giveaway
    And chance picks "Kettle_Kat" for "the draw"
    When I press "Draw a winner"
    And I close ShowSteward
    Then nobody is drawn
    When I start ShowSteward
    Then Kettle_Kat is drawn
    And ShowSteward says "Kettle_Kat wins Elden Ring key!" in chat
    When ShowSteward restarts
    Then Kettle_Kat is drawn
    And nothing is said in chat

  @core @viewers/giveaway-closed-while-names-spin
  Scenario: Closed while the names are still on the wheel
    Given "Wheel" is in the layout on air
    And chance picks "Kettle_Kat" for "the draw"
    And the giveaway "Elden Ring key" is running, with:
      | what        | is                     |
      | At the draw | The names on the wheel |
      | Entered     | 12                     |
    When I press "Draw a winner"
    And I close ShowSteward
    Then nobody is drawn
    When I start ShowSteward
    Then Kettle_Kat is drawn
    And ShowSteward says "Kettle_Kat wins Elden Ring key!" in chat
