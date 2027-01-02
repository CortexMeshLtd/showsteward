Feature: An old version of OBS

  @screen @2c/obs-32-warning @shell/carry-on-with-obs-32
  Scenario: OBS 32 works, but not everything
    Given OBS 32.0.0 is open
    When I open the dashboard
    Then the OBS panel says "OBS 32: some things may not work"
    When I open the OBS page
    Then the page says "You are on OBS 32"
    And I can press "Get the latest OBS"
    When I press "Carry on"
    Then the page says "OBS 32: some things may not work"
    When I press "Update OBS"
    Then "obsproject.com/download" opens in my browser
    And I am told "OBS download page opened in your browser"
    When I open the dashboard
    Then the OBS panel says "Healthy"
    And the OBS panel doesn't say "OBS 32: some things may not work"

  @core @shell/carry-on-is-remembered
  Scenario: I am not asked again about the same OBS
    Given OBS 32.0.0 is open
    When I press "Carry on"
    And ShowSteward restarts
    Then I am not asked anything
    When OBS is updated to 32.1.0
    And ShowSteward restarts
    Then I am not asked anything
    When OBS is updated to 33.0.3
    And ShowSteward restarts
    Then I am warned of nothing

  @screen @2c/obs-too-old
  Scenario: OBS is too old, and still is when I check
    Given OBS 30.2.3 is open
    When I open the dashboard
    Then the dashboard says:
      | words                                                                                       |
      | Your OBS is too old.                                                                        |
      | You have OBS 30.2.3.                                                                        |
    And I can press "Get the latest OBS"
    When I open the OBS page
    Then the page says:
      | words                                                                                       |
      | Your OBS is too old                                                                         |
      | You have OBS 30.2.3. ShowSteward needs OBS 32 or later, and works best with OBS 33 or later. |
    When I press "Check again" on "Your OBS is too old"
    And 1 second passes
    Then I am told "Checked: OBS 30.2.3 is still running"
    And OBS isn't connected
