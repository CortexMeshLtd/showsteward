Feature: Holding alerts while I am busy

  @core @2b/hold-alerts-raid-plays
  Scenario: Alerts wait for as long as I need, and a raid still plays
    Given I am live
    And "Longest an alert may wait" is set to "5 minutes"
    And alerts are held
    When Kettle_Kat follows me
    Then nothing shows on stream
    And Kettle_Kat's follow alert is waiting
    When OtherStreamer raids me with 42 viewers
    Then OtherStreamer's raid alert plays
    When SubSam subscribes at tier 1
    And 2 hours pass
    And my stream ends
    Then 2 alerts are waiting
    When I press "Play them one by one"
    Then the alerts play in this order:
      | who        | alert  |
      | Kettle_Kat | follow |
      | SubSam     | sub    |
    And alerts are playing

  @core @alerts/held-by-rule
  Scenario: A rule holds my alerts, and clearing them doesn't end the hold
    Given the scene on air is "Gaming"
    And I have the rule "Boss fight", with:
      | what         | is                               |
      | When it runs | OBS switches to scene Boss fight |
      | What it does | Hold alerts                      |
    When I switch to the scene "Boss fight"
    Then alerts are held
    When 2 people follow me within 10 seconds
    And I press "Clear waiting alerts"
    Then 0 alerts are waiting
    And alerts are held
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert is waiting

  @screen @alerts/held-strip-says-what
  Scenario: What the dashboard says while alerts are held
    Given it is "Friday 20:51"
    And the dashboard is open
    When I open "More alert controls"
    Then "Hold alerts" says "New alerts wait, nothing is lost. You choose how they play when you come back."
    When I press "Hold alerts"
    Then the page says "Alerts are held. New ones wait until you let them play."
    When Kettle_Kat follows me
    Then the page says "Alerts are held: 1 is waiting until you let them play"
    And Activity has:
      | line                | note | button |
      | Kettle_Kat followed | Held |        |
    When SubSam subscribes at tier 1
    Then "Play them one by one" is the main button
    When Rookwood cheers 100 bits
    Then the page says "Alerts are held: 3 are waiting until you let them play"
    And the page says "1 follow, 1 sub and 100 bits. Held since 20:51."
    And "Catch up in one" is the main button

  @screen @alerts/held-menu-choices
  Scenario: How I can let held alerts play
    Given the channel reward "Hydrate" plays an alert
    And alerts are held
    And the dashboard is open
    When I press "Play them one by one"
    Then I am told "Alerts play again as they come in"
    When I choose "Hold alerts" in the menu of "More alert controls"
    And VipVera redeems "Hydrate"
    Then I can press "Play them one by one"
    And the page has no "Catch up in one"
    When 3 people follow me within 1 minute
    And I open "More alert controls"
    Then the menu has:
      | choice               |
      | Catch up in one      |
      | Play them one by one |
      | Keep holding         |
    And the menu's "Catch up in one" says "2 alerts"
    And the menu's "Play them one by one" says "about 1 min"
    When I press "Keep holding"
    Then the page says "Alerts are held: 4 are waiting until you let them play"
