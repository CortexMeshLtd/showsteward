Feature: Setting up the Now playing card

  @screen @38/widget-in-no-layout
  Scenario: Its settings before it is in a layout
    Given there is no "Now playing" in the layout "Main"
    And "For how long" is set to "4"
    When I open the Music page
    And I open "Settings"
    And I press "Playing"
    And I press "Open it in Overlay layouts"
    Then the page says "Not in Main yet"
    And the page says "It shows on stream once it is in a layout."
    And I can't press "Show" on "Show it now"
    When I turn off "Show artist"
    And I go to another page and come back
    Then "Show artist" is off
    When I press "Add it to Main"
    Then the page doesn't say "Not in Main yet"
    And the preview shows "Now playing"
    When I press "Show" on "Show it now"
    Then I am told "Showing the widget on your overlay for 4 seconds"

  @screen @overlays/card-time-out-of-range
  Scenario: How long it shows, and the words for a request
    Given I have the widget "Now playing"
    And "For how long" is set to "8"
    And I have the settings of the widget "Now playing" open
    When I set "For how long" to "2"
    Then the page says "Type a whole number from 3 to 60."
    When I set "For how long" to "61"
    Then the page says "Type a whole number from 3 to 60."
    And ShowSteward isn't asked to do anything
    When I set "When to show it" to "Always"
    Then the page has no "For how long"
    When I type "Picked by {name}" in "Words for a request"
    Then the page says "It says “Picked by Rookwood”."
    When I type "" in "Words for a request"
    Then the page says "Leave it empty to show nothing"
    And the page doesn't say "It says"

  @core @38/show-it-now
  Scenario Outline: Seeing the card without music, for as long as I choose
    Given "Now playing" is at the "bottom right" of the layout "Main"
    And "For how long" is set to "<seconds>"
    And no music is playing
    When 1 minute passes
    Then on stream, "Now playing" isn't showing
    When I show the Now playing card now
    Then on stream, "Now playing" has:
      | what   | is                |
      | Mark   | Test              |
      | Title  | Paperweight Waltz |
      | Artist | Hold Music Heroes |
    And on stream, "Now playing" is at the "bottom right"
    When <less> seconds pass
    Then on stream, "Now playing" is showing
    When 1 second passes
    Then on stream, "Now playing" isn't showing

    Examples:
      | seconds | less |
      | 3       | 2    |
      | 4       | 3    |
      | 10      | 9    |
      | 60      | 59   |

  @core @38/show-widget-off
  Scenario: Showing a card that the layout on air doesn't show
    Given OBS has the scenes:
      | scene    | layout | sources |
      | Gameplay | Main   | ShowSteward Music |
      | BRB      | Breaks | ShowSteward Music |
    And I have the widget "Now playing"
    And there is no "Now playing" in the layout "Breaks"
    And "Now playing" is hidden in the layout "Main"
    And "For how long" is set to "8"
    And I have these songs:
      | song        | artist          | label          |
      | Paper Boats | Northern Arcade | Play on stream |
    When I play "Paper Boats"
    And I show the Now playing card now
    Then I am told "The Main layout is on stream now and hides the now playing widget. Show it in Overlay layouts, then try again."
    And on stream, "Now playing" isn't showing
    When "Now playing" isn't hidden in the layout "Main"
    And 8 seconds pass
    Then on stream, "Now playing" isn't showing
    When I show the Now playing card now
    Then on stream, "Now playing" has:
      | what  | is          |
      | Mark  |             |
      | Title | Paper Boats |
    When I switch to the scene "BRB"
    And I show the Now playing card now
    Then I am told "The Breaks layout is on stream now and doesn't have the now playing widget. Add it in Overlay layouts, then try again."

  @screen @real-overlay @38/artwork-artist-and-corner @38/request-words-and-size
  Scenario: What the card shows, how big it is and where
    Given "Demo in OBS" is off
    And on stream, "Now playing" has:
      | what   | is              |
      | Title  | Paper Boats     |
      | Artist | Northern Arcade |
      | Cover  | yes             |
    And I have the settings of the widget "Now playing" open
    When I turn off "Show artwork"
    Then on stream, "Now playing" has:
      | what   | is              |
      | Title  | Paper Boats     |
      | Artist | Northern Arcade |
      | Cover  | none            |
    When I turn off "Show artist"
    Then on stream, "Now playing" has:
      | what   | is          |
      | Title  | Paper Boats |
      | Artist |         |
      | Cover  | none        |
    When I set "Text size" to "150%"
    Then on stream, "Now playing" is 1.5 times as big
    And nothing reaches out of "Now playing" on stream
    When I drag "Now playing" to Across 48, Down 54
    Then on stream, "Now playing" is at the "top left"

  @screen @real-overlay @38/theme-or-own-look @38/own-theme
  Scenario: The card looks like the rest of the overlay
    Given I have the theme "Lantern"
    And on stream, "Now playing" says "Paper Boats"
    When I put the theme "Neon" on stream
    Then on stream, these are drawn in the theme "Neon":
      | what        |
      | Now playing |
    When I put the theme "Cosy" on stream
    Then on stream, these are drawn in the theme "Cosy":
      | what        |
      | Now playing |
    When I put the theme "Clean" on stream
    Then on stream, these are drawn in the theme "Clean":
      | what        |
      | Now playing |
    When I put the theme "Lantern" on stream
    And I change the theme "Lantern" to have:
      | what                  | is    |
      | Now playing's text    | green |
      | Now playing's corners | 0 px  |
    Then on stream, "Now playing" has:
      | what    | is     |
      | Words   | green  |
      | Corners | square |

  @core @overlays/card-has-no-theme-of-its-own
  Scenario: A card that had a theme of its own follows the overlay now
    Given I have the widget "Now playing"
    And the theme "Cosy" is on stream
    And an older ShowSteward drew the Now playing card in the theme "Neon"
    When I start ShowSteward
    And I show the Now playing card now
    Then on stream, these are drawn in the theme "Cosy":
      | what        |
      | Now playing |
    And the settings of "Now playing" have no theme to choose
