Feature: An update that is ready

  @screen @1a/old-addresses-and-update-ready
  Scenario: Update ready shows only once an update has downloaded, and can wait until I quit
    Given there is no update
    When I open the dashboard
    Then the page has no "Update ready"
    When the update "1.0.1" is downloading
    Then the page has no "Update ready"
    When the update "1.0.1" has downloaded
    Then "Update ready" has a dot
    When I press "Update ready"
    Then the page says "Update ready: 1.0.1"
    And I can press:
      | button             |
      | What's new         |
      | When I next quit   |
      | Restart and update |
    When I press "When I next quit"
    And I press "Update ready"
    Then the page says "It installs when you next quit ShowSteward. Your layout, queue and sign-ins are kept."
    And I can press:
      | button             |
      | What's new         |
      | Restart and update |

  @screen @show/no-update-while-live
  Scenario: An update never restarts ShowSteward while I am live, and asks first when I am not
    Given I am live
    When the update "1.0.1" has downloaded
    And I press "Update ready"
    Then the page says "ShowSteward never restarts while you are live"
    And I can press:
      | button     |
      | What's new |
    When my stream ends
    And I press "Restart and update"
    Then I am asked "Restart ShowSteward to install version 1.0.1?"
    And ShowSteward isn't asked to do anything

  @screen @show/old-links-open-the-studio
  Scenario Outline: An old link opens the page where it is now, and the dashboard stays
    Given the dashboard is open
    When I follow an old link to "<link>"
    Then the Studio is open at "<now>"
    And the dashboard is open

    Examples:
      | link                      | now                 |
      | Alerts                    | Alerts              |
      | Commands                  | Commands            |
      | Automation                | Automation          |
      | Music                     | Music               |
      | Animations                | Themes, Animations  |
      | Ad breaks, on the Twitch page | Warnings, Ad breaks |
