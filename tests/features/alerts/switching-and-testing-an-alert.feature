Feature: Switching an alert off, and testing one

  @core @4/follow-switched-off
  Scenario: An alert I switched off doesn't play, until I switch it on
    Given the follow alert is off
    When I send a test follow
    Then no alert plays
    And I am told "No test alert was shown. This alert is turned off."
    When Kettle_Kat follows me
    Then nothing shows on stream
    And Activity says "Kettle_Kat followed"
    When I turn on the follow alert
    And Rookwood follows me
    Then Rookwood's follow alert plays

  @core @4/test-an-alert
  Scenario: Testing alerts that are on and off, and on a scene that has no overlay
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    |        |
    And the hype train alert is off
    When I test the cheer alert
    Then the cheer alert plays
    And I am told "Test cheer sent to your overlay. Nothing was sent to Twitch."
    When all the alerts have played
    And I test the hype train alert
    Then the hype train alert plays
    And I am told "Test Hype Train sent to your overlay. Nothing was sent to Twitch. This alert is still switched off."
    And the hype train alert is off
    When all the alerts have played
    And I switch to the scene "BRB"
    And I test the cheer alert
    Then I am told 'No test was played. "BRB" is on stream now and has no overlay, so nothing on it can be seen or heard. Give it a layout in Overlay layouts, or change scene in OBS, then try again.'
    And 0 alerts are waiting

  @core @alerts/test-never-acts
  Scenario: Only the real thing switches my scene and says something in chat, never a test or a replay
    Given the scene on air is "Gaming"
    And the raid alert has:
      | what                | is       |
      | Switch OBS scene    | Raid     |
      | Send a chat message | Welcome! |
    When I test the raid alert
    Then the raid alert plays
    When all the alerts have played
    Then nothing changes in OBS
    And nothing is said in chat
    When OtherStreamer raids me with 42 viewers
    And all the alerts have played
    Then ShowSteward says "Welcome!" in chat
    And the scene on air is "Raid"
    When I switch to the scene "Gaming"
    And I replay OtherStreamer's raid alert
    Then OtherStreamer's raid alert plays
    When all the alerts have played
    Then the scene on air is "Gaming"
    And ShowSteward has said "Welcome!" in chat 1 time

  @journey @alerts/test-seen-in-obs
  Scenario: A test goes from the Alerts page to my stream
    Given my overlay is open in OBS
    And I am on the Alerts page
    When I press "Test" on "Cheer"
    Then viewers see "alexplays"
    When all the alerts have played
    Then Activity has:
      | line                                                     | note |
      | alexplays cheered 250 bits · "for the creeper's funeral" | Test |
