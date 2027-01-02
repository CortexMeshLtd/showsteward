Feature: The Studio is a second window

  @journey @9/opens-second-window @9/one-studio-only
  Scenario: The Studio opens beside the dashboard, and there is only ever one
    Given I have the song "First Light"
    When I press "Music" on "the dashboard"
    And I press "Open library" on "the dashboard"
    Then the Studio is on the Music page
    And "Music" is lit in the menu
    And "Music" is still open on the dashboard
    When I open the Alerts page
    And I press "Open Studio (settings and editors)" on "the dashboard"
    Then the Studio is on the Alerts page
    When I press "Open Studio" on "the tray icon"
    Then the Studio is on the Alerts page
    When I press "Music" on "the dashboard"
    And I press "Open library" on "the dashboard"
    Then the Studio is on the Music page
    When I close the dashboard
    And I start ShowSteward
    Then the dashboard opens
    And ShowSteward has 2 windows

  @screen @9/stays-on-its-page
  Scenario: Open Studio leaves the Studio as it is
    Given I have the command "!hello"
    When I open the Music page
    And I press "Open Studio (settings and editors)" on "the dashboard"
    Then the Studio is on the Music page
    When I open the Animations page
    And I press "Open Studio (settings and editors)" on "the dashboard"
    Then the Studio is on the Animations page
    When I open the command "!hello"
    And I type "Hello there" in "Reply in chat"
    And I press "Open Studio (settings and editors)" on "the dashboard"
    Then my changes are still on the page
    And I am not asked anything

  @journey @9/works-without-main-window @9/close-keeps-dashboard-working @9/size-and-place-kept
  Scenario: Each window works without the other
    Given the dashboard is open
    And I am on the Commands page
    When I close the dashboard
    And I press "New command"
    And I fill in:
      | box           | words         |
      | Viewers type  | !hug          |
      | Reply in chat | A hug for you |
    And I press "Save"
    Then the command "!hug" has:
      | what          | is            |
      | Reply in chat | A hug for you |
    When I open the Home page
    And I press "Open dashboard"
    Then the dashboard opens
    When I open the Alerts page
    And I move the Studio and make it smaller
    And I close the Studio
    And I choose "Chat lines" in the menu of "Test"
    Then the Chat panel has 5 test lines
    When I press "Open Studio (settings and editors)" on "the dashboard"
    Then the Studio is on the Home page
    And the Studio is the size and in the place I left it

  @by-hand @to-build @shell/studio-comes-to-the-front @shell/main-window-back-from-tray
  Scenario: The window I ask for comes to the front
    Given the Studio is open behind the dashboard
    When I press "Open Studio (settings and editors)" on "the dashboard"
    Then the Studio is in front of the dashboard
    When I press "Music" on "the dashboard"
    And I press "Open library" on "the dashboard"
    Then the Studio is in front of the dashboard
    When I close the dashboard
    And I press "Open dashboard" on "the tray icon"
    Then the dashboard opens
    And the Studio is open
