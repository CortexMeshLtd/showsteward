Feature: I am told when Twitch or OBS is lost

  @core @32b/obs-closed-notification
  Scenario Outline: I am told when a connection is lost and when it is back, but not of a short drop
    Given <service> is connected
    When the connection to <service> is lost for 14 seconds
    Then I am told nothing
    When the connection to <service> is lost for 20 seconds
    Then I am told "Lost the connection to <service>" 1 time
    And I am told "<service> is connected again"

    Examples:
      | service |
      | OBS     |
      | Twitch  |

  @core @shell/nothing-lost @shell/signed-out-is-not-lost
  Scenario: Nothing is said to be lost when it isn't
    Given OBS is closed
    And I am signed in to Twitch
    When ShowSteward restarts
    And 1 minute passes
    And OBS opens
    And 1 minute passes
    Then I am told nothing
    When I disconnect OBS
    And OBS closes
    And I connect OBS
    And 1 minute passes
    And OBS opens
    And 1 minute passes
    Then I am told nothing
    When I disconnect Twitch
    And OBS closes
    And 20 seconds pass
    Then I am told only "Lost the connection to OBS"

  @screen @shell/lost-message-goes @shell/one-message-each
  Scenario: Each connection has a message of its own, which goes once it is no longer true
    Given the dashboard says "Lost the connection to Twitch"
    And the dashboard says "Lost the connection to OBS"
    When OBS answers again
    Then I am told "OBS is connected again"
    And the message "Lost the connection to OBS" is gone
    And the message "Lost the connection to Twitch" is there
    When Twitch answers again
    Then the message "Lost the connection to Twitch" is gone
    When the connections to Twitch and OBS are lost
    Then the message "Lost the connection to Twitch" is there
    And the message "Lost the connection to OBS" is there
    When I disconnect OBS
    Then the message "Lost the connection to OBS" is gone
    When I disconnect Twitch
    Then the message "Lost the connection to Twitch" is gone

  @screen @shell/quiet-while-setting-up-obs
  Scenario: Setting up OBS doesn't say that OBS is lost
    Given OBS is connected
    And setup is open on its OBS step
    When the connections to Twitch and OBS are lost
    Then I am told "Lost the connection to Twitch"
    And I am not told "Lost the connection to OBS"

  @core @shell/windows-message-with-no-window
  Scenario: Windows tells me when no window of ShowSteward is open
    Given OBS is connected
    And the dashboard is open
    When OBS closes
    And 15 seconds pass
    Then I am told "Lost the connection to OBS" 1 time
    And Windows tells me nothing
    When OBS opens
    And 1 minute passes
    And I close the dashboard
    And OBS closes
    And 15 seconds pass
    Then Windows tells me "Lost the connection to OBS"

  @core @shell/windows-message-goes-when-back
  Scenario: Windows' message goes from its notification centre once OBS is back
    Given OBS is connected
    When OBS closes
    And 15 seconds pass
    Then Windows tells me "Lost the connection to OBS"
    And the message is still in Windows' notification centre
    When OBS opens
    Then the message is gone from Windows' notification centre

  @by-hand @to-build @shell/real-windows-notification
  Scenario Outline: The notification in Windows opens the dashboard
    Given OBS is connected
    And the dashboard <dashboard>
    When OBS closes
    And 15 seconds pass
    Then Windows tells me "Lost the connection to OBS"
    When I press the notification
    Then the dashboard opens

    Examples:
      | dashboard    |
      | is minimised |
      | isn't open   |
