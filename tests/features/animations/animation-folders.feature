Feature: Finding my way round the animations

  @screen @10/base-then-themes
  Scenario: A folder for everyday animations, then one for each theme
    Given the theme "Marquee" is on stream
    And I have these themes:
      | name   | animations of mine |
      | Autumn | 1                  |
      | Winter | 12                 |
    When I open the Animations page
    Then the list has:
      | Folder           |
      | Base animations  |
      | Marquee          |
      | Winter           |
      | Autumn           |
      | Clean            |
      | Neon             |
      | Cosy             |
      | Ammo crate       |
      | Paintball        |
      | Standing stone   |
      | Stained glass    |
      | Patchwork        |
      | Blueprint        |
      | Night tape       |
      | Bramble          |
      | Pit board        |
      | Heritage stripes |
    And these say:
      | what    | says          |
      | Marquee | On stream     |
      | Autumn  | 18 animations |
      | Winter  | 29 animations |
    And "Base animations" is the biggest folder, with 6 animations drawn on it

  @screen @10/search-all-folders
  Scenario: Search looks in every folder at once
    Given I have the animation "Raid wipe", with:
      | what   | is   |
      | Folder | Cosy |
    And I am on the Animations page
    When I type "zzzz" in "Search every folder"
    Then the page says "Nothing here matches."
    When I type "wipe" in "Search every folder"
    Then the list has:
      | Animation    | Folder          |
      | Wipe         | Base animations |
      | Curtain wipe | Base animations |
      | Raid wipe    | Cosy            |
    When I type "cosy · raid" in "Search every folder"
    And I choose "Cosy · Raid"
    Then "Cosy" opens
    And "Cosy · Raid" is chosen

  @screen @animations/press-a-search-result
  Scenario: One of mine that I found opens its folder too
    Given I have the animation "Raid party"
    And I am on the Animations page
    When I type "raid party" in "Search every folder"
    And I choose "Raid party"
    Then "Base animations" opens
    And "Raid party" is chosen

  @screen @10/plays-beside-tiles
  Scenario: What there is to know about an animation is beside the tiles
    Given "!hype" plays the animation "Hype burst"
    And I have the folder "Base animations" open
    When I choose "Hype burst"
    Then these say:
      | what      | says    |
      | Made with | HTML    |
      | Length    | 4.0 s   |
      | Sound     | Airhorn |
      | Used by   | !hype   |
    When I press "Play"
    Then only "Hype burst" is playing
    And a picture stands in for my game behind it
    And nothing shows on stream
    When I choose "GG stamp"
    Then "Used by" says "Nothing yet"
    When I put the theme "Cosy" on stream
    Then "Hype burst" has the look of the theme "Cosy"

  @screen @10/fewer-tiles
  Scenario: A kind and "Videos" narrow the tiles together
    Given I have these animations:
      | name   | made with |
      | Leaves | HTML      |
      | Party  | Video     |
    And I have the folder "Base animations" open
    When I press "Added by you"
    Then the list has 2 animations
    And "Leaves" is in the list
    And "Party" is in the list
    When I press "Videos"
    Then the list has 1 animation
    And "Party" is in the list
    When I press "Celebrations"
    Then the page says "Nothing here matches."
    When I press "Videos"
    And I press "All"
    Then the list has 28 animations

  @screen @10/details-slide-over @10/dialog-stays-on-resize
  Scenario: An animation of mine in a narrow window
    Given I have the animation "Party"
    And the Studio is 900 by 768
    And I have the folder "Base animations" open
    When I choose "Party"
    Then "Party" slides over the tiles from the right
    When I press the key "Esc"
    Then the tiles have the whole width of the page
    And the keyboard is on "Party"
    When I choose "Rename…" in the menu of "Party"
    And I type "Big party" in "Name"
    And the Studio is 1366 by 768
    And the Studio is 900 by 768
    Then "Name" has the words "Big party"
    And the keyboard is on "Name"
    When I press the key "Esc"
    Then the keyboard is on "Party"
    And "Big party" isn't in the list

  @screen @10/old-links-still-open
  Scenario Outline: Links I kept from before still open the right page
    Given I have the animation "Party"
    When I open a link I kept to "<what>"
    Then <opens>

    Examples:
      | what                          | opens                       |
      | the animation library         | the Animations page opens   |
      | the animation library's files | the Your files page opens   |
      | my animation Party            | the animation "Party" opens |
