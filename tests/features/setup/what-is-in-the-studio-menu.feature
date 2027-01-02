Feature: What is in the Studio's menu

  @screen @92/short-menu @setup/add-features-opens-features @92/switches-change-menu @setup/basics-or-everything
  Scenario Outline: A new copy starts with a short menu, and I choose what is in it
    Given I have just installed ShowSteward
    And the Studio is <size>
    When I open the Studio
    Then my menu has 20 pages
    And "Add features" is in view
    When I press "Add features"
    Then the page says "Choose what's in your menu. Hiding something never switches it off or deletes anything."
    And "Quotes" isn't in my menu
    When I turn on "Quotes"
    Then "Quotes" is in my menu
    When I press "Just the basics"
    Then my menu has 12 pages
    And I can't press "Just the basics"
    When I press "Show everything"
    Then my menu has 38 pages
    And I can't press "Show everything"

    Examples:
      | size                |
      | its usual size      |
      | as small as it goes |

  @screen @setup/empty-group-goes @92/page-not-in-menu @setup/add-to-menu-from-the-page
  Scenario: A group goes when it is empty, and a page that isn't in my menu still works
    Given I am on the Features page
    And "Wheels" isn't in my menu
    When I turn off "Music"
    And I turn off "Mixer"
    And I turn off "Sounds"
    And I turn off "Read aloud"
    Then "Sound" isn't in my menu
    When I open the Wheels page
    Then the page says:
      | words                           |
      | Wheels isn't in your menu       |
      | You can still use it from here. |
    When I press "Add to menu"
    Then "Wheels" is in my menu
    And the page has no "Wheels isn't in your menu"

  @screen @92/narrow-window-and-light
  Scenario: Features fits a narrow window
    Given the Studio is as small as it goes
    And "Theme" is set to "Light"
    When I open the Features page
    Then the cards are one under another
    And nothing is cut off

  @core @92/set-up-adds-itself @setup/taken-out-stays-out @setup/hidden-page-keeps-working @setup/one-menu-for-every-profile
  Scenario: What I set up comes into the menu, and what I take out stays out and keeps working
    Given I have just installed ShowSteward
    And I am signed in to Twitch
    And I have the profile "Charity"
    And Firebot has:
      | what    | name   | is  |
      | counter | Deaths | 340 |
    When I bring everything across from Firebot
    Then "Counters" is in my menu
    And "Counters" is marked "In use"
    When I take "Counters" out of my menu
    And ShowSteward restarts
    Then "Counters" isn't in my menu
    When I make the counter "Wins", with:
      | what    | is    |
      | Command | !wins |
      | Count   | 3     |
    And ModMina says "!wins" in chat
    Then ShowSteward says "Wins so far: 3" in chat
    And "Counters" isn't in my menu
    When I take "Music" out of my menu
    And I switch to the profile "Charity"
    Then "Music" isn't in my menu

  @core @setup/menu-kept-by-old-copies
  Scenario: A copy already in use keeps everything in its menu
    Given my set-up is from before "I could choose what is in the menu"
    When I start ShowSteward
    Then my menu has 38 pages

  @core @setup/set-up-file-brings-a-menu
  Scenario: Somebody's set-up file doesn't hide what I use
    Given I have the wheel "Dares"
    And I have the file "Party.showsteward", with:
      | what | is                                       |
      | Menu | Music, Chat filters, and no Wheels       |
    When I bring in the set-up file "Party.showsteward" with its menu
    Then my menu is the one in the file "Party.showsteward", and "Wheels, Mod view"
