Feature: Somebody else's HTML is looked at first

  @screen @9e/page-with-two-looks
  Scenario: Look at both, keep one and leave the other out
    Given I have the file "arcade.showsteward.html", with:
      | what                     | is         |
      | HTML for Goal bar        | somebody's |
      | HTML for Latest follower | somebody's |
    When I choose the file "arcade.showsteward.html"
    Then "Goal bar" says "Look at it first"
    And "Latest follower" says "Look at it first"
    And the page has no "Add theme"
    When I press "Look at the 2 widgets"
    Then the preview shows "Goal bar"
    And the page shows what is inside it, its HTML as words, and buttons that try it
    When I press the key "Escape"
    Then "Goal bar" says "Look at it first"
    And "Latest follower" says "Look at it first"
    When I press "Look at the 2 widgets"
    And I press "Keep it, see the next"
    Then the preview shows "Latest follower"
    When I press "Leave it out"
    Then "Latest follower" says "Left out"
    And I can press "Add theme"

  @screen @looks/keep-after-all
  Scenario: Keep the one I left out after all, and see both on the new theme's card
    Given I have the file "arcade.showsteward.html", with:
      | what                     | is         |
      | Name                     | Arcade     |
      | HTML for Goal bar        | somebody's |
      | HTML for Latest follower | somebody's |
    And I kept the HTML in "arcade.showsteward.html" for "Goal bar"
    And I pressed "Leave it out"
    When I press "Look again" on "Latest follower"
    Then I can't press "Keep it"
    And the page says "It can be kept once you have seen it"
    When the preview has drawn it
    And I press "Keep it"
    Then "Goal bar" says "Kept"
    And "Latest follower" says "Kept"
    When I press "Add theme"
    Then "Arcade" says "2 widgets with their own HTML"
    And the preview draws:
      | part                              | what | is         |
      | Goal bar, on Arcade's card        | HTML | somebody's |
      | Latest follower, on Arcade's card | HTML | somebody's |

  @core @9e/replace-theme-html
  Scenario: Replace my theme with a newer copy, undo it, and add it as another
    Given I have the theme "Arcade", with:
      | what              | is   |
      | HTML for Goal bar | red  |
      | HTML for Chat     | none |
    And I have the file "arcade.showsteward.html", with:
      | what              | is     |
      | Name              | Arcade |
      | HTML for Goal bar | blue   |
      | HTML for Chat     | plain  |
    When I keep the HTML in "arcade.showsteward.html" for "Goal bar" and "Chat"
    And I add the theme in "arcade.showsteward.html", and answer "Replace mine with this one"
    Then the theme "Arcade" has:
      | what                              | is    |
      | HTML for Goal bar                 | blue  |
      | HTML for Goal bar, version before | red   |
      | HTML for Chat                     | plain |
    When I press "Undo"
    Then the theme "Arcade" is as I left it
    When I keep the HTML in "arcade.showsteward.html" for "Goal bar" and "Chat"
    And I add the theme in "arcade.showsteward.html", and answer "Keep both"
    Then the theme "Arcade (2)" has:
      | what              | is    |
      | HTML for Goal bar | blue  |
      | HTML for Chat     | plain |
    When I press "Undo"
    Then there is no theme "Arcade (2)"

  @core @looks/add-without-html
  Scenario: Add a theme without its HTML
    Given I have the file "arcade.showsteward.html", with:
      | what              | is         |
      | Name              | Arcade     |
      | HTML for Goal bar | somebody's |
    When I choose the file "arcade.showsteward.html"
    And I answer "Add without the HTML"
    Then the theme "Arcade" has:
      | what              | is           |
      | HTML for Goal bar | the built-in |

  @screen @9e/unusable-look-left-out
  Scenario: One widget's HTML has a mistake, and I put it right
    Given I have the file "arcade.showsteward.html", with:
      | what                     | is                           |
      | HTML for Goal bar        | somebody's                   |
      | HTML for Latest follower | with a button that runs code |
    When I choose the file "arcade.showsteward.html"
    Then the page says "The rest of the theme is fine"
    And "Latest follower" says "Can't be added"
    When I press "What's wrong" on "Latest follower"
    Then I see which line of "arcade.showsteward.html" has the button
    And the page says "It can't be used as it is"
    When I press "Check again"
    Then I am told "Checked again. It still can't be used."
    When I change the file "arcade.showsteward.html" to have:
      | what                     | is         |
      | HTML for Latest follower | somebody's |
    And I press "Check again"
    Then I am told "Checked. Latest follower passes now."
    And "Latest follower" says "Look at it first"
    And the page has no "Add theme"

  @core @looks/add-without-the-bad-one
  Scenario: Add the theme without the HTML that can't be used
    Given I have the file "arcade.showsteward.html", with:
      | what                     | is                           |
      | Name                     | Arcade                       |
      | HTML for Goal bar        | somebody's                   |
      | HTML for Latest follower | with a button that runs code |
    When I keep the HTML in "arcade.showsteward.html" for "Goal bar"
    And I answer "Add without it"
    Then I am told "Arcade added to Your themes, without some of its HTML"
    And I am told "Left out: Latest follower. Import the file again to get it."
    And the theme "Arcade" has:
      | what                     | is           |
      | HTML for Goal bar        | somebody's   |
      | HTML for Latest follower | the built-in |

  @core @looks/page-changed-while-looking
  Scenario: The file changes after I looked at it
    Given I have the file "arcade.showsteward.html", with:
      | what              | is         |
      | Name              | Arcade     |
      | HTML for Goal bar | somebody's |
    When I keep the HTML in "arcade.showsteward.html" for "Goal bar"
    And I change the file "arcade.showsteward.html" to have:
      | what              | is         |
      | HTML for Goal bar | other HTML |
    And I answer "Add theme"
    Then I am told "The file has changed since you looked at its HTML. Look at it again first. Nothing was added."
    And there is no theme "Arcade"
