Feature: Go back to HTML I had before

  Background:
    Given the theme "My Marquee" is on stream
    And the versions of "Goal bar" in "My Marquee" are:
      | version | HTML              |
      | 5       | a gold bar        |
      | 4       | a green bar       |
      | 3       | a blue bar        |
      | 2       | a red bar         |
      | 1       | the built-in HTML |

  @screen @86/look-versions
  Scenario: Look at an older version, put it back in the editor, and change my mind
    Given the HTML of "Goal bar" is open in the theme "My Marquee"
    When I open "Versions"
    And I choose "Version 2"
    Then these are drawn side by side:
      | what          | HTML       |
      | Version 2     | a red bar  |
      | On stream now | a gold bar |
    And the page shows only the lines that change
    When I press "Put version 2 back"
    Then I am told "Version 2 is back in the editor"
    And the editor has "a red bar"
    And the page says "HTML not saved"
    When I press "Undo"
    Then the editor has "a gold bar"
    When I press "Back to the built-in one"
    Then the editor has "the built-in HTML"
    When I press "Undo"
    Then the editor has "a gold bar"
    And nothing is saved

  @core @86/back-to-built-in @looks/old-version-saved-as-new
  Scenario: An old version saved is the newest one, and the built-in one leaves no versions
    Given my theme "My Marquee" has my own HTML for "Image"
    When I change the HTML of "Goal bar" in "My Marquee" to "version 2"
    And I save the theme "My Marquee"
    Then on stream, "Goal bar" is drawn with "a red bar"
    And the versions of "Goal bar" in "My Marquee" are:
      | version | HTML              | from      |
      | 6       | a red bar         | version 2 |
      | 5       | a gold bar        |           |
      | 4       | a green bar       |           |
      | 3       | a blue bar        |           |
      | 2       | a red bar         |           |
      | 1       | the built-in HTML |           |
    When I change the HTML of "Goal bar" in "My Marquee" to "the built-in HTML"
    And I change the HTML of "Image" in "My Marquee" to "the built-in HTML"
    Then on stream, "Goal bar" is drawn with "a red bar"
    When I save the theme "My Marquee"
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    And on stream, "Image" is drawn with "the built-in HTML"
    And "Goal bar" has 0 versions in "My Marquee"

  @screen @looks/no-versions-of-the-built-in
  Scenario: The built-in HTML has no versions to go back to
    Given in the theme "My Marquee", "Counter" is drawn with "the built-in HTML"
    And the HTML of "Counter" is open in the theme "My Marquee"
    When I open "More"
    Then I can't press "Versions"

  @core @looks/last-twenty-versions
  Scenario: The last 20 versions are kept
    Given "Counter" has 20 versions in "My Marquee"
    And the oldest version of "Counter" in "My Marquee" is "the built-in HTML"
    When I change the HTML of "Counter" in "My Marquee" to "a red number"
    And I save the theme "My Marquee"
    Then "Counter" has 20 versions in "My Marquee"
    And in the theme "My Marquee", "Counter" is drawn with "a red number"
    And the oldest version of "Counter" in "My Marquee" is "my first change"
