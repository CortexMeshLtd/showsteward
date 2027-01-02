Feature: Going back in the Studio

  @screen @9/back-bar-path @9/escape-is-back
  Scenario Outline: A page below another says where it is, and every way back goes back
    When I open the About and support page
    Then the page has no "Back"
    When I press "View notices"
    Then the bar at the top says "About and support › Licences and notices"
    When I go back with "<way>"
    Then the Studio is on the About and support page

    Examples:
      | way                         |
      | Back                        |
      | About and support           |
      | Esc                         |
      | Alt + Left                  |
      | the back button on my mouse |

  @screen @9/back-to-where-from
  Scenario: Back goes to where I came from, until I choose a page in the menu
    Given I am on the Home page
    When I press "Add a command"
    And I go back with "Back to Home"
    Then the Studio is on the Home page
    When I press "Add a command"
    And I choose "Commands" in the menu
    And I press the key "Esc"
    Then the Studio is on the Commands page
    When I press "New command"
    Then the page doesn't say "Back to Home"
    When I go back with "Back"
    Then the Studio is on the Commands page

  @screen @shell/back-after-reopening
  Scenario: Back from a page the dashboard opened
    Given my last stream was:
      | what    | is                      |
      | Started | Friday 18 December 2026 |
    And its recap is ready
    And I am on the Commands page
    And I closed the Studio
    When I open the recap of "Friday 18 December" from the dashboard
    And I go back with "Back"
    Then the Studio is on the Recaps page

  @screen @shell/three-pages-deep
  Scenario: Back along a longer path
    When I open the Restore a whole backup page
    Then the bar at the top says "Backups and moving › Restore from a backup › Restore a whole backup"
    When I go back with "Backups and moving"
    Then the Studio is on the Backups and moving page
    And the page has no "Back"

  @screen @shell/tabs-are-not-pages-back
  Scenario: Back leaves a page, however many of its tabs I looked at
    Given I am on the Themes page
    When I open the theme "Bramble"
    And I choose "Alerts"
    And I choose "Look"
    And I go back with "Back"
    Then the Studio is on the Themes page

  @screen @shell/back-asks-about-unsaved-work @shell/escape-closes-first @shell/no-back-under-a-question
  Scenario Outline: Going back closes what is open first, and never loses work I didn't save
    Given I am on the Commands page
    And I pressed "New command"
    When I type "Hello there" in "Reply in chat"
    And I press the key "Esc"
    Then the keyboard is in no box
    And "Reply in chat" has the words "Hello there"
    When I open "When it runs"
    And I press "Add a check"
    And I press the key "Esc"
    Then no menu is open
    And "Reply in chat" has the words "Hello there"
    When I go back with "<way>"
    Then I am asked "Save your changes to this command?"
    When I go back with "<way under the question>"
    Then I am asked "Save your changes to this command?"
    When I press the key "Esc"
    Then "Save your changes to this command?" closes
    And my changes are still on the page

    Examples:
      | way                         | way under the question      |
      | Back                        | Alt + Left                  |
      | Esc                         | the back button on my mouse |
      | the back button on my mouse | the back button on my mouse |
