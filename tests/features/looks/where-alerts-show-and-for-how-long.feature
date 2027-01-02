Feature: Where alerts come in, and how long they stay

  @screen @9d/alerts-widget-time-and-side
  Scenario: Alerts come in from the side I chose and stay for the time I set
    # Live, so that the demo of the layout does not play in OBS meanwhile.
    Given I am live
    When I open the settings of the widget "Alerts"
    And I choose "Set a time" for "How long they show"
    Then "Seconds they show" says "6"
    When I type "9" in "Seconds they show"
    And I choose "Left" for "Where they enter from"
    And I press "Look closer"
    Then the page says "A sample follow alert: it comes in from the left and stays 9 seconds."
    And the preview shows "an alert coming in from the left"
    When Kettle_Kat follows me
    Then on stream, "Alerts" comes in from "the left"
    When 8 seconds pass
    Then on stream, "Alerts" is showing
    When 2 seconds pass
    Then on stream, "Alerts" isn't showing

  @screen @looks/how-long-alerts-can-stay
  Scenario Outline: How long an alert can stay
    Given I have the widget "Alerts", with:
      | what               | is        |
      | How long they show | 9 seconds |
    And I have the settings of the widget "Alerts" open
    When I type "<typed>" in "Seconds they show"
    And I press the key "Enter"
    Then alerts stay for <kept> seconds
    And the page <says it> "Type a number from 1 to 60."

    Examples:
      | typed | kept | says it     |
      | 1     | 1    | doesn't say |
      | 60    | 60   | doesn't say |
      | 0     | 9    | says        |
      | 0.5   | 9    | says        |
      | 61    | 9    | says        |

  @core @looks/copy-alerts-time-and-side
  Scenario: Another layout gets the same time and side
    Given I have the layout "Main", with:
      | widget | Where they enter from | How long they show |
      | Alerts | Left                  | 9 seconds          |
    And I have the layout "Breaks", with:
      | widget | Where they enter from | How long they show |
      | Alerts | Right                 | 6 seconds          |
    When I copy "Alerts" from the layout "Main" to the layout "Breaks", with only "Settings"
    Then the layout "Breaks" has:
      | widget | Where they enter from | How long they show |
      | Alerts | Left                  | 9 seconds          |

  @core @9d/old-reward-animation-moves
  Scenario: A reward from an earlier ShowSteward plays as a full-screen effect
    Given the reward alert is off
    And "Alerts and full-screen effects share the screen" is on
    And an earlier ShowSteward saved a rule that plays an animation with alerts for the reward "Hype"
    When Kettle_Kat redeems "Hype"
    Then on stream, "Full-screen effects" is showing
    When SubSam subscribes at tier 1
    Then SubSam's sub alert plays
    And on stream, "Full-screen effects" is showing
