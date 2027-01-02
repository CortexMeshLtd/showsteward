Feature: HTML from a set-up file or a backup waits until I have looked at it

  Background:
    Given the theme "Lava lair" is on stream
    And the HTML of "Goal bar" in "Lava lair" came in a file, and I haven't looked at it

  @core @86/set-up-file-look-waits @looks/keep-waiting-html
  Scenario: My viewers see the built-in one until I keep the file's, and a copy doesn't get round it
    Given the theme "Lava lair" has:
      | what            | is    |
      | Widgets' accent | green |
    When my overlay opens in OBS
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    And on stream, the theme draws:
      | part    | what   | is    |
      | Widgets | Accent | green |
    When I copy the theme "Lava lair" as "Lava 2"
    And I put the theme "Lava 2" on stream
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    When I put the theme "Lava lair" on stream
    And I keep the HTML of "Goal bar" in "Lava lair"
    Then on stream, "Goal bar" is drawn with "the file's HTML"

  @core @looks/waiting-html-with-a-mistake
  Scenario: HTML that can't be used can't be kept
    Given the HTML of "Goal bar" in "Lava lair" has "a script" in it
    When I keep the HTML of "Goal bar" in "Lava lair"
    Then I am told "Scripts can't be used in this HTML."
    And on stream, "Goal bar" is drawn with "the built-in HTML"

  @screen @looks/look-at-waiting-html
  Scenario: Find out that it is waiting, look at it, and leave it for now
    When I open the settings of the widget "Goal bar"
    Then the page says "Its HTML stays off until you have looked at it"
    And I can press "Look at it"
    When I open the HTML of "Goal bar" in "Lava lair"
    Then the page says "This HTML stays off until you have looked at it"
    And the editor has "the file's HTML"
    And I can't type in "HTML"
    When I press "Look at it"
    Then the preview is drawn with "the file's HTML"
    And the question says "Its HTML and CSS"
    When 2 seconds pass
    Then I can press "Keep it"
    When I press "Not now"
    Then the page says "This HTML stays off until you have looked at it"

  @screen @looks/kept-html-is-mine-to-change
  Scenario: Once I keep it, the HTML is mine to change
    When I open the HTML of "Goal bar" in "Lava lair"
    And I press "Look at it"
    And 2 seconds pass
    And I press "Keep it"
    Then I am told "Goal bar is kept"
    And I can type in "HTML"

  @core @looks/html-back-from-a-backup
  Scenario Outline: HTML in a backup of mine waits too, unless this computer has it already
    Given in the theme "My Marquee", "Goal bar" is drawn with "<now>"
    And I have the backup "Friday", with:
      | what                     | is        |
      | Goal bar in "My Marquee" | a red bar |
    When I bring back the backup "Friday"
    And I put the theme "My Marquee" on stream
    Then on stream, "Goal bar" is drawn with "<on stream>"

    Examples:
      | now               | on stream         |
      | a red bar         | a red bar         |
      | the built-in HTML | the built-in HTML |
