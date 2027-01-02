Feature: Giving my theme to somebody else

  @screen @9e/export-theme-file @9e/export-as-page
  Scenario: Export a theme file with the keyboard
    Given I have the theme "Creeper Cosy", with:
      | what    | is            |
      | Picture | Pink card.png |
      | Font    | BlockyCraft   |
    And I am on the Themes page
    When I choose "Export…" in the menu of "Creeper Cosy"
    Then "Theme page" is chosen
    And "Theme page" says "Recommended"
    And the page says:
      | words                                                                                                         |
      | In it: how all five parts look, its picture, Pink card.png, and its font, BlockyCraft.                        |
      | Not in it: your channel, viewers, sign-ins, layouts or folders. The names people see on the page are made up. |
    When I press the key "Down"
    Then "Theme file" is chosen
    When I press the key "Enter"
    Then I am told "Creeper Cosy is exported"
    And the page says:
      | words                          |
      | creeper-cosy.showsteward-theme |
      | Videos\ShowSteward\Exports     |
    When I press "Show in folder"
    Then the folder of "creeper-cosy.showsteward-theme" opens, with the file picked
    When I press the key "Escape"
    And I choose "Export…" in the menu of "Creeper Cosy"
    Then "Theme file" is chosen

  @screen @looks/picture-of-the-page
  Scenario: See the page before I export it
    Given I have the theme "Creeper Cosy"
    And I am on the Themes page
    When I choose "Export…" in the menu of "Creeper Cosy"
    Then the preview shows "a small still picture of the page"

  @screen @looks/after-exporting-a-page
  Scenario: What I can do with a page I have just exported
    Given I have the theme "Creeper Cosy"
    And I am on the Themes page
    When I choose "Export…" in the menu of "Creeper Cosy"
    And I press the key "Enter"
    Then I am told "Creeper Cosy is exported"
    When I press the key "Enter"
    Then "creeper-cosy.showsteward.html" opens in my browser
    When I press "Save the theme file too"
    Then the page says "Theme file saved"
    And ShowSteward saves the file "creeper-cosy.showsteward-theme"
    When I press "Save a copy somewhere else…"
    And I save it in the folder "Desktop" as "creeper-cosy.showsteward.html"
    Then I am told "Saved a copy to Desktop"
    When I press the key "Escape"
    Then the keyboard is on "More for Creeper Cosy"

  @screen @9e/export-ticks-and-channel-name
  Scenario: Which HTML can go in the file, and what the export warns me of
    Given I have the theme "Creeper Cosy", with:
      | what                     | is                              |
      | HTML for Goal bar        | off, as it slowed my stream     |
      | HTML for Latest follower | mine, with my channel on line 8 |
      | HTML for Alert card      | mine                            |
      | HTML for Nether fund     | mine, for that one goal         |
      | HTML for Counter         | mine                            |
      | HTML for Chat            | waiting for me to look at it    |
    And I am on the Themes page
    When I choose "Export…" in the menu of "Creeper Cosy"
    Then "Counter" is on
    And "Latest follower" is on
    And "Alerts" is on
    And "Goal bar" is off
    And "Chat" is off
    And "Goal bar" says "Can't go in the file"
    And "Chat" says "Can't go in the file"
    And the page has no "Nether fund"
    And the page says:
      | words                                                           |
      | Left out: the HTML that 1 widget or alert has for itself.       |
      | Only the card goes in the page                                  |
      | Your channel name is in the HTML of Latest follower             |
      | on line 8 of its HTML. Anyone you send the page to can read it. |
    And the page doesn't say "Not in it: your channel"
    When I turn off "Latest follower"
    Then "Latest follower" says "Stays out of the file. Your own theme keeps it"
    And the page doesn't say "Your channel name is in the HTML of Latest follower"
    And the page says "Not in it: your channel"

  @screen @looks/export-twice
  Scenario: Export a theme twice, and both files are in my Videos
    Given I have the theme "Creeper Cosy"
    And I am on the Themes page
    When I choose "Export…" in the menu of "Creeper Cosy"
    And I choose "Theme file"
    And I press "Export"
    Then ShowSteward saves the file "creeper-cosy.showsteward-theme"
    When I press the key "Escape"
    And I choose "Export…" in the menu of "Creeper Cosy"
    And I press "Export"
    Then ShowSteward saves the file "creeper-cosy-2.showsteward-theme"

  @core @looks/unticked-html-stays-out
  Scenario Outline: Leave one widget's HTML out, and add the file on another PC
    Given I have the theme "Creeper Cosy", with:
      | what                     | is                              |
      | HTML for Goal bar        | mine                            |
      | HTML for Latest follower | mine, with my channel on line 8 |
      | Raid's animation         | Creeper pop, one of mine        |
    When I turn off "Goal bar"
    And I export the theme "Creeper Cosy" as a "<kind>"
    Then ShowSteward saves the file "<file>"
    And the file "<file>" has:
      | what                     | is                              |
      | HTML for Goal bar        | none                            |
      | HTML for Latest follower | mine, with my channel on line 8 |
    And the theme "Creeper Cosy" is as I left it
    When I add the file "<file>" on another PC
    Then the theme "Creeper Cosy" has:
      | what             | is          |
      | Raid's animation | Creeper pop |

    Examples:
      | kind       | file                           |
      | Theme page | creeper-cosy.showsteward.html  |
      | Theme file | creeper-cosy.showsteward-theme |

  @core @looks/big-picture-in-page
  Scenario: A page gets a smaller copy of a picture bigger than 10 MB
    Given I have the theme "Creeper Cosy", with:
      | what    | is                  |
      | Picture | Castle.png, 10.1 MB |
    When I export the theme "Creeper Cosy" as a "Theme page"
    Then the file "creeper-cosy.showsteward.html" has:
      | what    | is                           |
      | Picture | a smaller copy of Castle.png |
    And the theme "Creeper Cosy" is as I left it

  @screen @looks/font-too-big-for-page
  Scenario: A font that is too big for a page
    Given I have the theme "Creeper Cosy", with:
      | what | is                 |
      | Font | BlockyCraft, 11 MB |
    And I am on the Themes page
    When I choose "Export…" in the menu of "Creeper Cosy"
    Then "Theme page" says "Too big"
    And I can't press "Theme page"
    And the page says "Its font is 11 MB, and a page holds up to 10 MB. Pick a smaller font in the theme to use this."
    And "Theme file" is chosen
    And I can press "Export"

  @core @looks/export-to-a-drive-that-is-gone
  Scenario: The drive I export to has been unplugged
    Given I have the theme "Creeper Cosy"
    When I export the theme "Creeper Cosy" as a "Theme file", to a drive that was unplugged
    Then I am told "The drive isn't there any more"
    And no theme file is made
