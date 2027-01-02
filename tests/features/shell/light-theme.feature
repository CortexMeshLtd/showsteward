Feature: The light theme can be read everywhere

  @journey @9u/light-title-bar
  Scenario: Every window changes together, up to its title bar
    Given "Theme" is set to "Dark"
    And the dashboard is open
    And I am on the Appearance page
    When I choose "Light" for "Theme"
    Then the dashboard is "light"
    And the Studio is "light"
    And the buttons at the top right of both are on a "light" title bar, with "dark" signs
    When I close the Studio
    And I open the Studio
    Then the Studio is "light" from the first moment it shows
    When I open the Appearance page
    And I choose "Dark" for "Theme"
    Then the dashboard is "dark"
    And the Studio is "dark"
    And the buttons at the top right of both are on a "dark" title bar, with "light" signs

  @by-hand @to-build @shell/real-windows-light-and-dark @shell/light-title-bar-in-real-windows
  Scenario: Both windows follow the real Windows
    Given the dashboard is open
    And the Studio is open
    When I choose "Light" for "Theme"
    Then neither window has a dark strip behind its minimise, maximise and close buttons
    When I choose "Match Windows" for "Theme"
    And Windows changes to "dark"
    Then the dashboard is "dark"
    And the Studio is "dark"
    When Windows changes to "light"
    Then the dashboard is "light"
    And the Studio is "light"

  @screen @9u/light-names-readable
  Scenario: Viewers' names can be read in the light theme, each in its own colour
    Given these people chatted:
      | who        | says  | name on Twitch |
      | Kettle_Kat | hello | pale yellow    |
      | Rookwood   | hello | pale pink      |
      | SubSam     | hello | pale green     |
      | VipVera    | hello | pale blue      |
    When I choose "Light" for "Theme"
    Then these names are easy to read, and still in their own colours:
      | who        | colour      |
      | Kettle_Kat | pale yellow |
      | Rookwood   | pale pink   |
      | SubSam     | pale green  |
      | VipVera    | pale blue   |
    When I open the command "!title"
    Then every name under "In chat" is easy to read, and still in its own colour
