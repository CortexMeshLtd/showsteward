Feature: Alerts take turns on stream

  @core @alerts/one-at-a-time
  Scenario Outline: Two alerts at once play one after the other, with a gap I choose
    Given "Gap between alerts" is set to "<gap>"
    And Kettle_Kat's follow alert is playing
    And SubSam's sub alert is waiting
    When Kettle_Kat's follow alert finishes
    And <just before> seconds pass
    Then nothing shows on stream
    When 0.5 seconds pass
    Then SubSam's sub alert is playing

    Examples:
      | gap   | just before |
      | 2 s   | 1.5         |
      | 3.5 s | 3           |

  @core @9a/alerts-together
  Scenario: Alerts can play at the same time, three at most
    Given "How Alerts runs" is set to "Together"
    When I send a test follow
    And I send a test sub
    And I send a test cheer
    Then 3 alerts are playing at the same time
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert is waiting
    When the follow alert finishes
    Then Kettle_Kat's follow alert plays

  @core @alerts/effect-waits-for-alert
  Scenario Outline: A full-screen effect waits for an alert unless I say otherwise, and a chat reply never waits
    Given "Alerts and full-screen effects share the screen" is <switch>
    And I have the command "!discord", with:
      | what          | is       |
      | Reply in chat | Join us! |
    And I have the command "!confetti", with:
      | what              | is             |
      | Play an animation | Confetti burst |
    And Kettle_Kat's cheer alert is playing
    When Rookwood says "!discord" in chat
    Then ShowSteward says "Join us!" in chat
    And Kettle_Kat's cheer alert is playing
    When Rookwood says "!confetti" in chat
    Then the animation "Confetti burst" plays <times>
    When Kettle_Kat's cheer alert finishes
    Then the animation "Confetti burst" plays 1 time

    Examples:
      | switch | times   |
      | off    | 0 times |
      | on     | 1 time  |

  @core @alerts/waited-too-long
  Scenario Outline: An alert that waited longer than I allow
    Given "Longest an alert may wait" is set to "5 minutes"
    And "If one waits too long" is set to "<choice>"
    And alerts are paused
    And Kettle_Kat followed me
    When 5 minutes pass
    And I let alerts play again
    Then Kettle_Kat's follow alert <what happens>

    Examples:
      | choice               | what happens               |
      | Skip it and note it  | doesn't play               |
      | Play a short version | plays in its short version |
      | Play it anyway       | plays at its full length   |

  @core @alerts/follow-burst-bundled
  Scenario Outline: A burst of follows becomes one alert
    Given "Bundle a burst of follows" is <switch>
    And Rookwood's cheer alert is playing
    When <number> people follow me within 10 seconds
    Then <waiting> alerts are waiting

    Examples:
      | switch | number | waiting |
      | on     | 4      | 4       |
      | on     | 5      | 1       |
      | on     | 12     | 1       |
      | off    | 5      | 5       |

  @core @alerts/burst-names-three
  Scenario: Who a burst of follows names on stream
    Given "Bundle a burst of follows" is on
    And Rookwood's cheer alert is playing
    When 5 people follow me within 10 seconds
    Then the alert that waits is called "5 follows"
    And Activity says "followed" 5 times
    When Rookwood's cheer alert finishes
    And 2 seconds pass
    Then the alert on stream names 3 people
    And viewers see "and 2 more"
    When 12 people follow me within 10 seconds
    Then the alert that waits is called "12 follows"

  @core @alerts/fifty-waiting-at-most
  Scenario: A flood of alerts stops at fifty waiting
    Given 50 alerts are waiting
    When Kettle_Kat cheers 100 bits
    Then 50 alerts are waiting
    And Kettle_Kat's cheer alert doesn't play
    And Activity says "Kettle_Kat cheered 100 bits"

  # Nothing I or a viewer can do makes an alert stick. That one which does is stopped after 2 minutes, and the next one plays, is in
  # packages/core/src/scheduler/scheduler.unit.test.ts.

  @core @alerts/stream-ends-clears-waiting
  Scenario: Alerts still waiting when my stream ends are cleared, and I can replay them
    Given I am live
    And "When you go offline" is set to "Clear what's waiting"
    And SubSam's sub alert is playing
    And Kettle_Kat's follow alert is waiting
    And Rookwood's cheer alert is waiting
    When my stream ends
    Then 0 alerts are waiting
    When all the alerts have played
    And I replay Kettle_Kat's follow alert
    Then Kettle_Kat's follow alert plays
    When all the alerts have played
    And I replay Rookwood's cheer alert
    Then Rookwood's cheer alert plays

  @core @alerts/kept-for-next-stream
  Scenario: Alerts I keep for my next stream
    Given I am live
    And "When you go offline" is set to "Keep it for next time"
    And SubSam's sub alert is playing
    And Kettle_Kat's follow alert is waiting
    When my stream ends
    And 1 day passes
    And my stream starts
    Then Kettle_Kat's follow alert plays
