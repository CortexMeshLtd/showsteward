Feature: Seeing and changing who has what

  @screen @64/balances-list @viewers/balances-order @viewers/balances-not-here-today
  Scenario: Who has how many, in the order I choose
    Given it is "Friday 18 December 2026"
    And these people have Coins:
      | who        | has   | last here  |
      | Kettle_Kat | 22320 | today      |
      | Rookwood   | 30000 | 3 days ago |
      | VipVera    | 80    | yesterday  |
    And I am live
    And I give Kettle_Kat 320 Coins
    When I open the Viewer points page
    Then the page says:
      | words               |
      | 3 viewers           |
      | 52,720 Coins in all |
    And the list has:
      | Viewer     | Coins  | This stream | Last here  |
      | Rookwood   | 30,000 | None        | Tue 15 Dec |
      | Kettle_Kat | 22,640 | +320        | Today      |
      | VipVera    | 80     | None        | Yesterday  |
    When I choose "Fewest first" for "Order"
    Then the list has:
      | Viewer     |
      | VipVera    |
      | Kettle_Kat |
      | Rookwood   |
    When I choose "A to Z" for "Order"
    Then the list has:
      | Viewer     |
      | Kettle_Kat |
      | Rookwood   |
      | VipVera    |
    When I choose "Last here first" for "Order"
    Then the list has:
      | Viewer     |
      | Kettle_Kat |
      | VipVera    |
      | Rookwood   |
    When I choose "Most first" for "Order"
    Then the list has:
      | Viewer     |
      | Rookwood   |
      | Kettle_Kat |
      | VipVera    |

  @screen @viewers/balances-find @viewers/balances-show-more @viewers/balances-headings-stay @viewers/balances-row-menu
  Scenario: Finding one viewer among many
    Given 60 viewers have Coins, Kettle_Kat among them
    When I open the Viewer points page
    And I scroll to the last row
    Then "Last here" is in view
    When I press "Show 10 more"
    Then the list "Balances" has 60 rows
    And "Find a viewer" is in view
    When I type "kettle" in "Find a viewer"
    Then the list has:
      | Viewer     |
      | Kettle_Kat |
    When I open the menu of "Kettle_Kat"
    Then I can press:
      | button          |
      | Open their card |
      | Add Coins       |
      | Remove Coins    |
      | Set their Coins |
    When I type "zzz" in "Find a viewer"
    Then the page says 'Nobody matches "zzz".'

  @screen @64/change-in-place
  Scenario Outline: Changing someone's Coins in their row
    Given Kettle_Kat has 100 Coins
    And I am on the Viewer points page
    When I press "Change" on "Kettle_Kat"
    And I choose "<how>"
    And I type "40" in "Coins"
    And <finish>
    Then Kettle_Kat has <has> Coins
    And I can press "Change" on "Kettle_Kat"

    Examples:
      | how    | finish                   | has |
      | Add    | I press the key "Enter"  | 140 |
      | Remove | I press "Save"           | 60  |
      | Set to | I press the key "Enter"  | 40  |
      | Add    | I press the key "Escape" | 100 |
      | Add    | I press "Cancel"         | 100 |

  @screen @viewers/balances-amount-refused
  Scenario Outline: An amount of Coins that can't be used
    Given Kettle_Kat has 100 Coins
    And I am on the Viewer points page
    When I press "Change" on "Kettle_Kat"
    And I choose "Remove"
    And I type "<typed>" in "Coins"
    And I press the key "Enter"
    Then I am told "<why>"
    And Kettle_Kat has 100 Coins

    Examples:
      | typed | why                       |
      | 101   | They have only 100 Coins. |
      | 0     | Write a number above 0.   |
      | 1.5   | Write a whole number.     |

  @screen @64/points-on-viewer-card @viewers/viewer-card-remove-too-many
  Scenario: Seeing and changing them on the viewer's card
    Given Kettle_Kat is 4th of 1482 with 500 Coins, 95 of them from this stream
    When I open Kettle_Kat's card
    Then Kettle_Kat's card has:
      | part  | says | under it                       |
      | Coins | 500  | 4th of 1,482 · +95 this stream |
    When I press "Add" on "Coins"
    And I type "50" in "Coins to add"
    And I press the key "Escape"
    Then Kettle_Kat has 500 Coins
    When I press "Add" on "Coins"
    And I type "50" in "Coins to add"
    And I press the key "Enter"
    Then I am told "Gave Kettle_Kat 50 Coins"
    And Kettle_Kat has 550 Coins
    When I press "Remove" on "Coins"
    And I type "551" in "Coins to remove"
    And I press the key "Enter"
    Then I am told "They have only 550 Coins."
    And Kettle_Kat has 550 Coins

  @screen @viewers/viewer-card-none-yet @viewers/viewer-card-two-currencies
  Scenario: The card of someone with nothing yet, with one currency and with two
    When I open NewHere's card
    Then NewHere's card has:
      | part  | says | under it                                                          |
      | Coins | 0    | Earning starts with their first minutes in chat while you're live |
    When I open the Viewer points page
    And I add the currency "Gems"
    And I open NewHere's card
    Then these say:
      | what  | says |
      | Coins | 0    |
      | Gems  | 0    |
    And I can press "Add" on "Coins"
    And I can press "Add" on "Gems"
    And the page has no "Remove"

  @core @viewers/balances-in-activity @viewers/balances-not-saved @viewers/points-balances-after-restart
  Scenario: My changes are in Activity, and one that can't be saved is put back
    Given Kettle_Kat has 100 Coins
    When I give Kettle_Kat 40 Coins
    And I take 80 Coins from Kettle_Kat
    And I set Kettle_Kat's Coins to 40
    Then Activity has:
      | line                              | note          |
      | You set Kettle_Kat's Coins to 40  | They have 40  |
      | You took 80 Coins from Kettle_Kat | They have 60  |
      | You gave Kettle_Kat 40 Coins      | They have 140 |
    When ShowSteward restarts
    Then Kettle_Kat has 40 Coins
    When my disk is full
    And I give Kettle_Kat 40 Coins
    Then I am told "ShowSteward could not save it on this computer. Try again."
    And Kettle_Kat has 40 Coins

  @core @viewers/points-follow-the-viewer @viewers/points-old-name-taken @viewers/points-mod-old-name
  Scenario: Coins stay with the person, not with the name
    Given I am not live
    And Kettle_Kat has 100 Coins
    When Kettle_Kat changes their name to "KettleKat2"
    And somebody new takes the name "Kettle_Kat"
    And the new Kettle_Kat says "!points" in chat
    Then ShowSteward says "Kettle_Kat has no Coins yet. They come with watching while I'm live." in chat
    When ModMina says "!addpoints @Kettle_Kat 50" in chat
    Then these people have Coins:
      | who                | has |
      | the new Kettle_Kat | 50  |
      | KettleKat2         | 100 |
    When KettleKat2 says "!points" in chat
    Then ShowSteward says "KettleKat2 has 100 Coins, 1st of 2." in chat

  @core @64/reset-everyone-undo @viewers/points-reset-undone @viewers/points-reset-undo-later @viewers/points-reset-not-saved
  Scenario: Everyone starts from 0, and undoing it gives back what they had
    Given these people have Coins:
      | who        | has |
      | Kettle_Kat | 50  |
      | Rookwood   | 80  |
    When I reset everyone's Coins
    Then these people have Coins:
      | who        | has |
      | Kettle_Kat | 0   |
      | Rookwood   | 0   |
    When ShowSteward restarts
    And I give Kettle_Kat 10 Coins
    And I undo the reset 2 times at once
    Then these people have Coins:
      | who        | has |
      | Kettle_Kat | 60  |
      | Rookwood   | 80  |
    When my disk is full
    And I reset everyone's Coins
    Then I am told "ShowSteward couldn't keep a copy first, so nothing was reset. Try again."
    And Kettle_Kat has 60 Coins

  @core @viewers/points-each-channel @viewers/points-reset-other-channel
  Scenario: Each channel has its own balances and its own reset
    Given I signed in to Twitch as "MyChannel"
    And Kettle_Kat has 100 Coins
    When I sign in to Twitch as "OtherStreamer"
    Then Kettle_Kat has 0 Coins
    When I give Kettle_Kat 5 Coins
    And I sign in to Twitch as "MyChannel"
    Then Kettle_Kat has 100 Coins
    When I reset everyone's Coins
    And I sign in to Twitch as "OtherStreamer"
    Then there is no reset to undo
    And Kettle_Kat has 5 Coins

  @screen @viewers/points-reset-asks @viewers/points-reset-undo-offered
  Scenario: Resetting asks first, and Balances offers to undo it
    Given it is "Monday 21 December 2026 20:00"
    And Kettle_Kat has 50 Coins
    When I open the Viewer points page
    And I press "Reset everyone"
    Then I am asked "Reset everyone's Coins?"
    And the keyboard is on "Keep them"
    When I answer "Keep them"
    Then Kettle_Kat has 50 Coins
    When I press "Reset everyone"
    And I answer "Reset everyone"
    Then I am told "Everyone's Coins are back to 0. Undo is in Balances until the next reset."
    And the page says "Reset on 21 Dec."
    And I can press "Undo"
