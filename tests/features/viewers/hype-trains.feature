Feature: Hype trains on stream

  Background:
    Given I am signed in to Twitch
    And these widgets are on my overlay:
      | widget         |
      | Hype train bar |

  @core @9j/real-hype-train
  Scenario: A hype train, from its start to its end
    Given the hype train alert is on
    And my best hype train is "level 5"
    When a hype train starts
    Then the hype train alert plays with:
      | words                        |
      | Hype Train                   |
      | All aboard!                  |
      | Cheer or sub to fill the bar |
    And on stream, "Hype train bar" has:
      | what      | is        |
      | Level     | 1         |
      | Time left | 5 minutes |
    When all the alerts have played
    And the top people of the hype train are:
      | who        | for  |
      | Kettle_Kat | bits |
      | SubSam     | subs |
    And a hype train is at level 4
    Then on stream, "Hype train bar" has:
      | what      | is         |
      | Level     | 4          |
      | Time left | 5 minutes  |
      | Top bits  | Kettle_Kat |
      | Top subs  | SubSam     |
    And no alert plays
    When the hype train ends
    Then the hype train alert plays with:
      | words                           |
      | Hype Train ended                |
      | Level 4                         |
      | Kettle_Kat, SubSam and everyone |
    And on stream, "Hype train bar" isn't showing
    When Twitch sends the hype train's progress from before its end
    Then on stream, "Hype train bar" isn't showing

  @core @viewers/hype-train-record
  Scenario Outline: A train that beats my best is a record
    Given the hype train alert is on
    And my best hype train is "<best>"
    And a hype train starts
    And all the alerts have played
    And a hype train is at level 4
    When the hype train ends
    Then the hype train alert plays with:
      | words   |
      | <words> |

    Examples:
      | best             | words                 |
      | level 3          | New Hype Train record |
      | level 4          | Hype Train ended      |
      | none before this | Hype Train ended      |

  @core @viewers/hype-train-never-ended
  Scenario: The bar without the alert, and a train that Twitch never ends
    Given the hype train alert is off
    When a hype train starts
    Then on stream, "Hype train bar" is showing
    And no alert plays
    When the hype train's time runs out
    But Twitch doesn't tell ShowSteward
    And 1 minute passes
    Then on stream, "Hype train bar" isn't showing

  @screen @viewers/hype-train-next-level
  Scenario: The train reaches a new level
    Given a hype train is at level 3
    When a hype train is at level 4
    Then on stream, "Hype train bar" says "Level 4 reached"
    When 3 seconds pass
    Then viewers don't see "Level 4 reached"

  @screen @viewers/shared-hype-train
  Scenario Outline: The bar says what is special about a train
    When a hype train starts that is "<special>"
    Then on stream, "Hype train bar" says "<words>"

    Examples:
      | special                   | words              |
      | shared with OtherStreamer | With OtherStreamer |
      | a Golden Kappa train      | Golden Kappa       |
