Feature: The alert controls on the dashboard

  @screen @2b/alert-controls-in-activity @2b/follow-plays-and-listed
  Scenario: A test follow with the alert controls in view
    Given I have just installed ShowSteward
    When I open the dashboard
    Then the Activity panel has these alert controls in one row:
      | control              |
      | Pause alerts         |
      | Skip this alert      |
      | Clear waiting alerts |
      | Mute alert sounds    |
      | More alert controls  |
    And I can't press "Skip this alert"
    And I can't press "Clear waiting alerts"
    When I send a test follow
    Then the Activity panel says "Playing: Test: Follow alert · SampleViewer"
    When the follow alert finishes
    Then the Activity panel says "Nothing playing"
    And Activity has:
      | line                  | note | button |
      | SampleViewer followed | Test | Replay |
    When I press "Mute alert sounds"
    Then "Mute alert sounds" is on

  @screen @2b/narrow-activity-controls
  Scenario: A narrow Activity panel keeps its controls in one row
    Given alerts are paused
    And Kettle_Kat followed me
    And the dashboard is open
    When I make the Activity panel 340 pixels wide
    Then the alert controls are in one row
    And "Kettle_Kat" is whole and on one line
    When I make the Activity panel narrower, a little at a time, from 600 pixels
    Then the alert controls move into "More alert controls" in the order "Mute alert sounds, Clear waiting alerts, Pause alerts, Skip this alert"
    When I choose "Mute alert sounds" in the menu of "More alert controls"
    Then "Mute alert sounds" is on

  @screen @alerts/narrow-panel-keeps-mute-in-sight
  Scenario: In a narrow Activity panel the sound button stays while alerts are muted
    Given alerts are paused
    And "Mute alert sounds" is on
    And Kettle_Kat followed me
    And the dashboard is open
    When I make the Activity panel narrower, a little at a time, from 600 pixels
    Then the alert controls move into "More alert controls" in the order "Clear waiting alerts, Pause alerts, Skip this alert"
    When I choose "Pause alerts" in the menu of "More alert controls"
    Then alerts are playing
    When all the alerts have played
    And I make the Activity panel 340 pixels wide
    Then the buttons on Kettle_Kat's line show, and cover none of its words

  @screen @alerts/clear-says-how-many
  Scenario: Pausing alerts, and clearing those that wait
    Given the dashboard is open
    When I make the Activity panel 600 pixels wide
    And I press "Pause alerts"
    And Kettle_Kat follows me
    And I press "Clear waiting alerts"
    Then I am told "Cleared 1 waiting alert"
    When 2 people follow me within 10 seconds
    Then the Activity panel says:
      | words     |
      | Paused    |
      | 2 waiting |
    When I press "Clear waiting alerts"
    Then I am told "Cleared 2 waiting alerts"
    When Rookwood follows me
    And Kettle_Kat cheers 100 bits
    And I press "Clear waiting alerts"
    Then I am told "Cleared 1. Kept the one paid for with real money"
    When Rookwood cheers 100 bits
    And I press "Clear waiting alerts"
    Then I am told "Nothing cleared. Kept the 2 paid for with real money"
