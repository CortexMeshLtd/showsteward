Feature: A theme file that can't be used

  @core @9e/not-a-theme-refused
  Scenario Outline: The reason a file is refused
    Given I have the file "<file>", with:
      | what  | is      |
      | It is | <it is> |
    When I choose the file "<file>"
    Then I am told "<title>"
    And I am told "<reason>"
    And nothing is saved

    Examples: Files
      | file                       | it is                          | title                      | reason                                                               |
      | holiday.showsteward-theme  | a photo that was renamed       | This file couldn't be read | It isn't a ShowSteward theme.                                        |
      | arcade.showsteward-theme   | a theme whose download stopped | This file couldn't be read | It is incomplete, probably because the download stopped early.       |
      | confetti.showsteward-anim  | an animation                   | This file couldn't be read | This is an animation. Import it from Animations, in Themes, instead. |
      | minecraft.showsteward-game | a game                         | This file couldn't be read | This is a game. Import it from Game layouts instead.                 |
      | huge.showsteward-theme     | far bigger than any theme      | This file couldn't be read | It is too large to be a theme file.                                  |

    Examples: Web pages
      | file                    | it is                         | title                                          | reason                                                                          |
      | news.html               | an ordinary web page          | There is no ShowSteward theme in this web page | If somebody sent it to you as a theme, ask them to export it again.             |
      | arcade.showsteward.html | a theme page cut off half way | This file stops partway through                | The download probably ended early. Download it again, or ask for it again.      |
      | arcade.showsteward.html | a page with two themes in it  | This page holds more than one theme            | A theme page holds one. Ask for each theme in a file of its own.                |
      | arcade.showsteward.html | a page with a damaged picture | The picture inside can't be used               | It is damaged, or it isn't a PNG, JPG or WebP picture. Ask for the theme again. |
      | arcade.showsteward.html | a page with a damaged font    | The font inside can't be used                  | It is damaged, or it isn't a TTF, OTF or WOFF2 font. Ask for the theme again.   |

  @core @looks/mistake-in-words
  Scenario Outline: A mistake in a theme page is told in plain words
    Given I have the file "arcade.showsteward.html", with:
      | what   | is   |
      | <what> | <is> |
    When I choose the file "arcade.showsteward.html"
    Then I am told '<answer>'
    And nothing is saved

    Examples:
      | what                | is  | answer                                                             |
      | the alerts' corners | 460 | Alerts corners must be a whole number from 0 to 80. It says "460". |
      | the alerts' shadow  | big | Alerts shadow must be none, soft, glow or hard. It says "big".     |

  @screen @9e/page-mistakes-by-line
  Scenario: Put two mistakes in a theme page right, and check it again
    Given I have the file "arcade.showsteward.html", with:
      | what                | is  | line |
      | the alerts' corners | 460 | 40   |
      | the alerts' shadow  | big | 43   |
    When I choose the file "arcade.showsteward.html"
    Then the page says:
      | words                                                                   |
      | Line 40 needs putting right                                             |
      | One more line needs putting right                                       |
      | Line 43: Alerts shadow must be none, soft, glow or hard. It says "big". |
    And I see line 40 marked, with the lines around it
    When I press "Check again"
    Then I am told "Checked again. It is still the same."
    When I change the file "arcade.showsteward.html" to have:
      | what                | is   |
      | the alerts' corners | 46   |
      | the alerts' shadow  | soft |
    And I press "Check again"
    Then I am told "Checked. It can be added now."
    And I can press "Add theme"

  @screen @looks/theme-from-newer-version
  Scenario: What a newer ShowSteward made
    Given I have these files:
      | name                    | made by a newer ShowSteward |
      | newer.showsteward.html  | the whole theme             |
      | arcade.showsteward.html | only the HTML for Goal bar  |
    When I choose the file "newer.showsteward.html"
    Then the page says "This theme was made by a newer ShowSteward"
    And I can press "Check for an update"
    When I press "Close"
    And I choose the file "arcade.showsteward.html"
    Then "Goal bar" says "Can't be added yet"
    And I can press "Check for an update"
    And I can press "Add without it"

  @screen @looks/drop-not-a-theme
  Scenario: Drop something else on Themes
    Given I am on the Themes page
    When I drop the file "Pink card.png"
    Then I am told "That isn't a theme"
    When I drop the file "minecraft.showsteward-game"
    Then I am told "It is a game. Import it from Game layouts instead."
