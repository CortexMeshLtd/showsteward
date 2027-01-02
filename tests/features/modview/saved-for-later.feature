Feature: What moderators prepare while ShowSteward is closed

  Background:
    Given ModMina is "Trusted" in my mod view
    And I have the wheel "Forfeits"

  @core @83/held-change-at-start @modview/a-saved-change-made-once @modview/what-never-clashes
  Scenario: What a moderator prepared is made when ShowSteward starts, and only once
    Given it is "Friday 20:00"
    And Kettle_Kat has 100 Coins
    And I changed the choices of the wheel "Forfeits" and the price of the channel reward "Hydrate!" after ModMina's copy was made
    And I closed ShowSteward
    When ModMina saves this for later:
      | what           | with                   |
      | Switch off     | Forfeits               |
      | Give points    | Kettle_Kat, 50         |
      | Make a wheel   | Snacks, with 2 choices |
      | Pause a reward | Hydrate!               |
    And it is "Friday 20:30"
    And I start ShowSteward
    Then I am not asked anything
    And the wheel "Forfeits" is off
    And Kettle_Kat has 150 Coins
    And I have the wheel "Snacks"
    And on Twitch, "Hydrate!" is "paused"
    And I can press "Undo" on "ModMina switched the wheel Forfeits off"
    When ShowSteward restarts
    Then Kettle_Kat has 150 Coins
    When I close ShowSteward
    And ModMina opens "Waiting" in my mod view
    Then in my mod view, these say:
      | change                             | says                                          |
      | Forfeits: switch off               | Made today at 20:30, when ShowSteward started |
      | kettle_kat: add 50 Coins           | Made today at 20:30, when ShowSteward started |
      | Snacks: a new wheel with 2 choices | Made today at 20:30, when ShowSteward started |
      | Hydrate!: pause                    | Made today at 20:30, when ShowSteward started |

  @core @modview/saved-change-not-made
  Scenario: A saved change isn't made once Twitch no longer lists her as my mod
    Given I closed ShowSteward
    And ModMina saved this for later:
      | what         | with              |
      | Add a choice | Forfeits, "Dance" |
    And Twitch no longer lists ModMina as my mod
    When I start ShowSteward
    Then the wheel "Forfeits" doesn't have "Dance"
    And Activity says "1 change from ModMina wasn't made"
    And Activity says "their mod view had ended"

  @core @modview/saved-from-a-copy-of-before
  Scenario Outline: A saved change isn't made when her copy is from before I took away what it needs
    Given <what I did>
    And I closed ShowSteward
    And ModMina, whose browser still had the copy from before that, saved this for later:
      | what         | with              |
      | Add a choice | Forfeits, "Dance" |
    When I start ShowSteward
    Then "my wheels" are as I left them
    And Activity says "1 change from ModMina wasn't made"
    And Activity says "<why>"

    Examples:
      | what I did                                        | why                              |
      | I deleted the wheel "Forfeits"                    | it was for a wheel since deleted |
      | I turned off "Make and change wheels" for ModMina | they may no longer change that   |

  # The relay itself decides this, so its own code (apps/relay/src/local) runs beside the Core here.
  @core @modview/withdraw-a-saved-change @modview/saved-changes-dropped-after-7-days
  Scenario: A saved change is withdrawn, and another waits longer than a week
    Given I closed ShowSteward
    And ModMina saved this for later:
      | what         | with              |
      | Add a choice | Forfeits, "Dance" |
    When ModMina withdraws it
    And I start ShowSteward
    Then the wheel "Forfeits" is as I left it
    And Activity doesn't say "prepared"
    When I close ShowSteward
    And ModMina saves this for later:
      | what         | with              |
      | Add a choice | Forfeits, "Dance" |
    And 8 days pass
    And I start ShowSteward
    Then the wheel "Forfeits" is as I left it
    When I close ShowSteward
    And ModMina opens "Waiting" in my mod view
    Then ModMina is told "Not made within 7 days, so it was dropped"

  @core @modview/relay-cannot-make-changes-up
  Scenario: Nobody in between can change my things
    Given I closed ShowSteward
    And ModMina saved this for later:
      | what       | with     |
      | Switch off | Forfeits |
    And a change that says it is from ModMina, but wasn't made on a device of hers, is waiting too
    When I start ShowSteward
    Then the wheel "Forfeits" is off
    And the other change isn't made

  @screen @83/closed-then-save-for-later @modview/pressed-as-touch-was-lost @modview/save-a-wheel-for-later @modview/back-in-touch
  Scenario: ShowSteward closes while her page is open, and she saves a change for later
    Given Kettle_Kat's follow alert is playing
    And ModMina opened my mod view
    When ModMina presses "Skip" in my mod view just as ShowSteward closes
    Then ModMina is told "Lost touch with MyChannel's ShowSteward"
    And ModMina is told "That may not have been done"
    When 30 seconds pass
    Then ModMina is told "ShowSteward is closed on MyChannel's PC"
    When ModMina changes the wheel "Forfeits" in my mod view
    And ModMina presses "Save for later" in my mod view
    Then ModMina is told "Held. It's made when ShowSteward starts"
    And ModMina is told "1 change waiting"
    And ModMina can press "Withdraw"
    When I start ShowSteward
    Then ModMina can use "Chat" and "Live" again, without opening my mod view again

  @screen @modview/what-can-be-prepared @modview/prepared-from-an-old-copy @modview/at-most-50-saved-changes
  Scenario: What can be prepared, from which copy, and how much
    Given "Slots" is on
    And ModMina opened my mod view on a phone
    When I close ShowSteward
    And 3 hours pass
    Then ModMina can see my wheels in my mod view, and when they were copied
    And in my mod view, these say:
      | page            | says                     |
      | Wheels          | Save for later           |
      | Games           | Save for later           |
      | Giveaways       | Save for later           |
      | Points          | Saving holds this change |
      | Channel rewards | Save for later           |
      | Chat            | Needs ShowSteward        |
      | Live            | Needs ShowSteward        |
    When ModMina saves 50 changes for later, and then one more
    Then ModMina is told "That wasn't held"
    And ModMina is told "You have 50 changes waiting already. Withdraw one to hold another."
    And ModMina is told "Waiting for ShowSteward · 50"
    When ModMina opens my mod view on a computer for the first time
    Then ModMina is told "This browser has no copy to prepare changes from"

  @screen @modview/what-was-made-while-closed
  Scenario: My dashboard says what was made
    Given ModMina prepared 2 changes while ShowSteward was closed, and both have just been made
    When I open the dashboard
    Then the page says "2 changes ModMina prepared while ShowSteward was closed were made"
    When I press "Show"
    Then both are listed, each with when she saved it and its own "Undo"
