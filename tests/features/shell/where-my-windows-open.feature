Feature: Where my windows open

  Background:
    Given I have a main monitor and a second one

  @core @shell/first-place-of-window
  Scenario: The first time
    Given I have never opened the dashboard before
    When I open the dashboard
    Then the dashboard is in the middle of my main monitor

  @core @shell/windows-open-where-they-were @shell/window-across-two-monitors
  Scenario Outline: A window I left <how I left it>
    Given I left the Studio at "<place>", "<how I left it>"
    When ShowSteward restarts
    And I open the Studio
    Then the Studio is at "<place>", "<how it is>"

    Examples:
      | place                             | how I left it                      | how it is     |
      | second monitor, 1200 by 800       | not maximised                      | not maximised |
      | second monitor, 1200 by 800       | maximised                          | maximised     |
      | second monitor, 1200 by 800       | full screen                        | full screen   |
      | second monitor, 1200 by 800       | maximised, then minimised          | maximised     |
      | second monitor, 1200 by 800       | not maximised, then minimised      | not maximised |
      | second monitor, 1200 by 800       | with that monitor at another scale | not maximised |
      | half on each monitor, 1200 by 800 | not maximised                      | not maximised |

  @core @shell/monitor-missing-at-opening @shell/window-keeps-its-monitor
  Scenario: Its monitor isn't there when I open a window
    Given I left the Studio at "second monitor, 1200 by 800"
    When I unplug "my second monitor"
    And I open the Studio
    Then the Studio is wholly on my main monitor
    And the Studio is 1200 by 800
    When I close the Studio
    And I plug in "my second monitor"
    And I open the Studio
    Then the Studio is at "second monitor, 1200 by 800"

  @core @shell/monitor-unplugged-and-back @shell/moved-wholly-on-screen
  Scenario: Its monitor goes and comes back while a window is on it
    Given I left the Studio at "second monitor, 1200 by 800"
    When I open the Studio
    And I unplug "my second monitor"
    And 1 second passes
    Then the Studio is wholly on my main monitor
    When I plug in "my second monitor"
    And 3 seconds pass
    Then the Studio is at "second monitor, 1200 by 800"
    When I unplug "my second monitor"
    And 3 seconds pass
    And I move the Studio to "main monitor, 1000 by 700"
    And I plug in "my second monitor"
    And 3 seconds pass
    Then the Studio is at "main monitor, 1000 by 700"

  @core @shell/minimised-while-unplugged
  Scenario: Its monitor goes and comes back, and I minimised the window meanwhile
    Given I left the Studio at "second monitor, 1200 by 800"
    When I open the Studio
    And I unplug "my second monitor"
    And 3 seconds pass
    And I minimise the Studio
    And I plug in "my second monitor"
    And 3 seconds pass
    And I bring the Studio up again
    Then the Studio is at "second monitor, 1200 by 800"

  @core @shell/screen-turned-or-scaled
  Scenario: Its monitor is turned or scaled in Windows
    Given I left the Studio at "second monitor, 2000 by 1000"
    When I open the Studio
    And my second monitor is turned to portrait
    And 3 seconds pass
    Then the Studio is wholly on my second monitor
    When my second monitor is turned to landscape
    And 3 seconds pass
    Then the Studio is at "second monitor, 2000 by 1000"
    When my second monitor's scale is 125%
    And 3 seconds pass
    Then the Studio is wholly on my second monitor
    When my second monitor's scale is 100%
    And 3 seconds pass
    Then the Studio is at "second monitor, 2000 by 1000"

  @by-hand @to-build @1/monitor-unplugged-or-turned @1/windows-come-back @91/on-its-own-monitor
  Scenario: With my real monitors
    Given the Studio is open on my real second monitor, and an extra window is maximised there
    When I unplug that monitor and plug it in again
    Then the Studio moves to my main monitor within a second, and is back where it was a few seconds after
    When I turn the monitor or change its scale, and change it back
    Then no ShowSteward window is left partly off a screen
    When I quit ShowSteward and start it again
    Then the extra window is maximised on that monitor, and the dashboard has the keyboard
    When I minimise the maximised window, restart Windows and open them all again
    Then each is on its own monitor, as it was
