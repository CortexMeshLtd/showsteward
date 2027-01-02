Feature: The Studio's pages fit any window

  @screen @9/smallest-window-fits
  Scenario Outline: Every page fits the window: <group>
    When I go through every page in the menu under "<group>", in windows of these sizes:
      | size         |
      | 800 by 520   |
      | 1920 by 1080 |
      | 3840 by 2160 |
    Then nothing is cut off
    And no page scrolls sideways
    And everything starts right under the page's title

    Examples:
      | group             |
      | Home              |
      | Alerts and chat   |
      | Sound             |
      | Viewers and games |
      | Your show         |
      | Safety            |
      | Look              |
      | Connections       |
      | App               |

  @screen @shell/pages-below-fit
  Scenario Outline: And so does every page below them: <group>
    When I go through every page below "<group>", in windows of these sizes:
      | size         |
      | 800 by 520   |
      | 1920 by 1080 |
      | 3840 by 2160 |
    Then nothing is cut off
    And no page scrolls sideways
    And everything starts right under the page's title

    Examples:
      | group             |
      | Alerts and chat   |
      | Sound             |
      | Viewers and games |
      | Your show         |
      | Safety            |
      | Look              |
      | Connections       |
      | App               |

  @screen @9/pages-use-the-room
  Scenario: A page of settings uses the room there is
    Given the Studio is 3840 by 2160
    When I open the General page
    Then the page has 3 columns
    And everything starts right under the page's title
    When the Studio is 1920 by 1080
    Then the page has 2 columns
    And everything starts right under the page's title
    When the Studio is 1280 by 720
    Then the page has 1 column
    And everything starts right under the page's title
    And nothing is cut off
    When the Studio is 1000 by 700
    Then the page has 1 column
    And nothing is cut off
    And the Studio is on the General page

  @screen @9u/small-window-nothing-cut
  Scenario Outline: Large text fits a narrow window
    Given the Studio is 900 by 640
    And "Text size" is set to "125%"
    And "Theme" is set to "<theme>"
    When I open the Home page
    Then nothing is cut off
    When I open the Appearance page
    Then nothing is cut off
    When I set "Text size" to "130%"
    And the Studio is as small as it goes
    Then "Text size" is in view
    When I set "Text size" to "100%"
    Then "Text size" is set to "100%"

    Examples:
      | theme |
      | Dark  |
      | Light |
