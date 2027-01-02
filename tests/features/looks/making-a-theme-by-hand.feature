Feature: Making a theme in a text editor

  @screen @9e/make-one-by-hand
  Scenario: Make a page to start from, with the keyboard
    When I open "New theme"
    And I type "Creeper Cosy" in "Name"
    And I press "Write it in a text editor instead"
    Then "Make a theme by hand" opens
    And "Name" has the words "Creeper Cosy"
    And "Plain" is chosen
    When I go to "Plain" with the keyboard
    And I press the key "Right"
    Then "Marquee copy" is chosen
    When I go to "Name" with the keyboard
    And I press the key "Enter"
    Then I am told "Creeper Cosy is ready to change"
    And the page says:
      | words                               |
      | Open it in your browser             |
      | Open the same file in a text editor |
      | Change a value, save, refresh       |
      | CHANGE THESE                        |
    When I press "Open it in my browser"
    Then "creeper-cosy.showsteward.html" opens in my browser

  @screen @looks/drop-picture-by-hand
  Scenario: Drop a picture for the theme I make by hand
    When I open "Make a theme by hand"
    And I drop the file "my-design.psd"
    Then the page says:
      | words                            |
      | "my-design.psd" couldn't be used |
    And I can press "Make the page"
    When I drop the file "Pink card.png"
    Then "A picture of your own" says "Pink card.png"

  @core @looks/by-hand-page-imports
  Scenario: The page I made by hand is no theme until I add it
    When I make the file "creeper-cosy.showsteward.html", with:
      | what    | is            |
      | Made    | by hand       |
      | Name    | Creeper Cosy  |
      | Copy of | Cosy          |
      | Picture | Pink card.png |
    Then ShowSteward saves the file "creeper-cosy.showsteward.html"
    And there is no theme "Creeper Cosy"
    When I change the file "creeper-cosy.showsteward.html" to have:
      | what   | is    |
      | Accent | green |
    And I add the theme in "creeper-cosy.showsteward.html"
    Then the theme "Creeper Cosy" has:
      | what    | is            |
      | Accent  | green         |
      | Picture | Pink card.png |

  @screen @looks/change-and-refresh
  Scenario: Change a line in a text editor and refresh the page
    When I make the file "creeper-cosy.showsteward.html", with:
      | what    | is           |
      | Made    | by hand      |
      | Name    | Creeper Cosy |
      | Copy of | Marquee      |
    And I open the file "creeper-cosy.showsteward.html" in my browser
    Then the telly draws:
      | part       | what | is    |
      | Alert card | Text | white |
    When I change the file "creeper-cosy.showsteward.html" to have:
      | what | is    |
      | Text | green |
    And I refresh the page in my browser
    Then the telly draws:
      | part       | what | is    |
      | Alert card | Text | green |
