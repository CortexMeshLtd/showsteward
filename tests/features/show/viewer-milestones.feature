Feature: Alerts for what viewers share in chat

  @screen @9f/five-new-alerts @9f/milestones-in-neon
  Scenario: Each milestone has its own alert, its own word and Neon's own animation
    Given I have just installed ShowSteward
    When I open the Alerts page
    Then the list "Twitch" has these among others:
      | alert           | switched |
      | Watch streak    | on       |
      | Sub upgrade     | on       |
      | Mod anniversary | on       |
      | Pay it forward  | off      |
      | Bits badge      | off      |
    When I choose "Watch streak"
    And I press "{streak}"
    Then the words "{streak}" are in the line I was typing
    When I open the theme "Neon"
    And I choose "Alerts"
    Then these say:
      | what            | says       |
      | Watch streak    | Neon's own |
      | Mod anniversary | Neon's own |
      | Sub upgrade     | Neon's own |

  @core @9f/test-streak-and-mod-anniversary @9f/streak-variable
  Scenario: Testing a milestone plays its card, in my own words too
    Given nothing has happened yet
    When I test the alert "Mod anniversary"
    Then viewers see "Moderator for 24 months"
    When PixelWarden's mod anniversary alert finishes
    And I test the alert "Watch streak"
    Then viewers see "Watch streak · 5 streams"
    And viewers see "mossy_owl"
    And viewers see "never missing the cosy builds"
    When mossy_owl's watch streak alert finishes
    And I set "First line" of the alert "Watch streak" to "{user} watched {streak} in a row"
    And I test the alert "Watch streak"
    Then viewers see "mossy_owl watched 5 in a row"
    When mossy_owl's watch streak alert finishes
    And I test the alert "Watch streak" with a streak of 60
    Then viewers see "mossy_owl watched 60 in a row"

  @core @9f/live-shared-streak
  Scenario: A milestone shared in chat plays its alert, and one that is off is only listed
    Given I am live
    And the alert "Bits badge" is off
    When Kettle_Kat shares a watch streak of 7 streams
    And SubSam keeps a gifted sub going
    And VipVera turns a Prime sub into a paid one
    And ModMina shares being a mod for 1 month
    Then the alerts play in this order:
      | who        | alert           | says                      |
      | Kettle_Kat | watch streak    | Watch streak · 7 streams  |
      | SubSam     | sub upgrade     | Upgraded their gifted sub |
      | VipVera    | sub upgrade     | Upgraded their Prime sub  |
      | ModMina    | mod anniversary | Moderator for 1 month     |
    When all the alerts have played
    And Kettle_Kat shares a bits badge of 1000
    Then nothing shows on stream
    And Activity says "Kettle_Kat reached the 1,000 bits badge"
