Feature: A theme page in anybody's browser

  @screen @9e/alert-look-in-page
  Scenario Outline: Try the theme's alerts on the page, with no internet
    Given I have the file "arcade.showsteward.html", with:
      | what                | is            |
      | Picture             | Pink card.png |
      | Font                | BlockyCraft   |
      | HTML for Alert card | <HTML>        |
    And my PC has no internet
    When I open the file "arcade.showsteward.html" in my browser
    Then the page has these stickers:
      | sticker | shows                         |
      | Alerts  | Pink card.png and BlockyCraft |
    When I type "<u>me</u>" in "Your name in lights"
    And I press the key "Enter"
    And 5 seconds pass
    And I press "<button>"
    Then the telly draws:
      | part       | what  | is                         |
      | Alert card | Alert | <alert>                    |
      | Alert card | HTML  | <HTML>                     |
      | Alert card | Name  | <u>me</u>, not underlined  |
      | Alert card | Moves | in and out as the built-in |

    Examples:
      | HTML         | button     | alert    |
      | the built-in | Follower   | follow   |
      | the built-in | Subscriber | sub      |
      | the built-in | Donation   | donation |
      | the built-in | Raid       | raid     |
      | Departures   | Follower   | follow   |
      | Departures   | Subscriber | sub      |
      | Departures   | Donation   | donation |
      | Departures   | Raid       | raid     |

  @screen @9e/widget-look-in-page @9e/chat-look-in-page @9e/events-and-credits-looks
  Scenario: HTML of my own in a page
    Given I have the file "arcade.showsteward.html", with:
      | what                 | is                                           |
      | HTML for Goal bar    | My look, red words                           |
      | HTML for Chat        | My chat, coloured names, moderators on green |
      | HTML for Event list  | My events, donations in gold                 |
      | HTML for End credits | My credits                                   |
      | HTML for Alert card  | Departures                                   |
    When I open the file "arcade.showsteward.html" in my browser
    Then the telly draws:
      | part        | what               | is                         |
      | Goal bar    | Words              | red                        |
      | Chat        | Lines              | plain, with coloured names |
      | Chat        | A moderator's line | on green                   |
      | Event list  | Made-up events     | plain lines                |
      | Event list  | The donation       | gold                       |
      | End credits | Shown              | no                         |
    And the page has these stickers:
      | sticker    | shows                              |
      | My look    | the goal bar                       |
      | My chat    | the chat                           |
      | My events  | made-up events                     |
      | My credits | made-up names under their headings |
      | Departures | an alert                           |
    When I type "<u>hello</u>" in "Say something"
    And I press "Send"
    Then the telly draws:
      | part | what          | is                           |
      | Chat | The last line | <u>hello</u>, not underlined |

  @screen @9e/change-html-on-the-page
  Scenario: Change HTML of my own on the page, and save a copy
    Given I have the file "arcade.showsteward.html", with:
      | what              | is                 |
      | HTML for Goal bar | My look, red words |
    When I open the file "arcade.showsteward.html" in my browser
    And I press "My look"
    And I change "color: red" to "color: blue" in "Or try it here first"
    Then the telly draws:
      | part     | what  | is   |
      | Goal bar | Words | blue |
    When I press "Save a copy"
    Then the file "arcade.showsteward.html" has:
      | what              | is                  |
      | HTML for Goal bar | My look, blue words |
    When I change "<b>" to "<script>" in "Or try it here first"
    Then the page says "scripts can't be used"
    And I can't press "Save a copy"

  @screen @looks/page-shows-mistake
  Scenario: The page itself says when a line is wrong
    Given I have the file "arcade.showsteward.html", with:
      | what                | is  | line |
      | the alerts' corners | 460 | 40   |
    When I open the file "arcade.showsteward.html" in my browser
    Then the page says "Line 40"
    And "Line 40" is in view

  @screen @looks/page-stands-still
  Scenario: The page stands still for people who asked for less motion
    Given I have the file "arcade.showsteward.html", with:
      | what              | is                |
      | HTML for Goal bar | My look, spinning |
    And my PC is set to show less motion
    When I open the file "arcade.showsteward.html" in my browser
    Then the telly draws:
      | part       | what  | is  |
      | Alert card | Moves | not |
      | Chat       | Moves | not |
      | Goal bar   | Moves | not |

  @screen @looks/page-paused
  Scenario: Pause stops everything on the page
    Given I have the file "arcade.showsteward.html", with:
      | what              | is                |
      | HTML for Goal bar | My look, spinning |
    When I open the file "arcade.showsteward.html" in my browser
    And I press "Pause"
    Then the telly draws:
      | part       | what  | is  |
      | Alert card | Moves | not |
      | Chat       | Moves | not |
      | Goal bar   | Moves | not |
