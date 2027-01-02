Feature: The Now playing card on stream

  Background:
    Given I have these songs:
      | song        | artist          | label          | cover |
      | Paper Boats | Northern Arcade | Play on stream | yes   |
      | Tidewater   | Northern Arcade | Play on stream | yes   |
      | Night Bus   | Ava Low         | Play on stream | yes   |
      | Secret Song | Ava Low         | Do not stream  | yes   |
    And "Now playing" is at the "bottom right" of the layout "Main"
    And "For how long" is set to "8"

  @core @38/real-track-tucks-away
  Scenario: Each new track shows its card, then it tucks away
    When I play "Paper Boats"
    Then on stream, "Now playing" has:
      | what   | is              |
      | Title  | Paper Boats     |
      | Artist | Northern Arcade |
      | Cover  | yes             |
    When 7 seconds pass
    Then on stream, "Now playing" is showing
    When 1 second passes
    Then on stream, "Now playing" isn't showing
    When I pause the music
    And I play the music again
    Then viewers can hear "Paper Boats"
    And on stream, "Now playing" isn't showing
    When I skip to "Tidewater"
    Then on stream, "Now playing" says "Tidewater"

  @core @38/always-shown
  Scenario: A card that always shows comes and goes with the music
    Given "When to show it" is set to "Always"
    When I play "Paper Boats"
    And 1 minute passes
    Then on stream, "Now playing" says "Paper Boats"
    When I pause the music
    Then on stream, "Now playing" isn't showing
    When I play the music again
    And 1 minute passes
    Then on stream, "Now playing" says "Paper Boats"

  @core @overlays/no-gap-between-cards
  Scenario: The next track takes a moment to load
    Given "When to show it" is set to "Always"
    And "Tidewater" takes 2 seconds to load
    And "Night Bus" takes 5 seconds to load
    When I play "Paper Boats"
    And I skip to "Tidewater"
    And 1 second passes
    Then on stream, "Now playing" says "Paper Boats"
    When 1 second passes
    Then on stream, "Now playing" says "Tidewater"
    When I skip to "Night Bus"
    And 2 seconds pass
    Then on stream, "Now playing" says "Tidewater"
    When 1 second passes
    Then on stream, "Now playing" isn't showing
    When 2 seconds pass
    Then on stream, "Now playing" says "Night Bus"

  @core @38/do-not-stream-hidden
  Scenario: A Do not stream track never shows its card
    Given I am not live
    And "When to show it" is set to "Always"
    When I play "Secret Song"
    Then I can hear "Secret Song"
    And on stream, "Now playing" isn't showing
    And nothing sent to my overlay has "Secret Song"
    When I play "Paper Boats"
    Then on stream, "Now playing" says "Paper Boats"
    When I mark "Paper Boats" as "Do not stream"
    Then on stream, "Now playing" isn't showing

  @core @38/requested-by
  Scenario Outline: The card names who asked for the track
    Given "Words for a request" is set to "<words>"
    And up next are:
      | song      | asked for by |
      | Tidewater | Rookwood     |
    When I skip to "Tidewater"
    Then on stream, "Now playing" has:
      | what             | is              |
      | Title            | Tidewater       |
      | Artist           | Northern Arcade |
      | Under the artist | <card>          |

    Examples:
      | words               | card                  |
      | Requested by {name} | Requested by Rookwood |
      | Picked by {name}    | Picked by Rookwood    |
      |                     |                       |

  @core @overlays/hidden-name-on-the-card
  Scenario: A name I hide on stream is hidden on the card
    Given Rookwood is called "Damn_Dave" on Twitch
    And "Cover swear words" is on
    And "How strict about swearing" is set to 'Everything, "damn" too'
    And up next are:
      | song      | asked for by |
      | Tidewater | Rookwood     |
    When I skip to "Tidewater"
    Then on stream, "Now playing" says "Requested by A viewer"
    And viewers don't see "Damn_Dave"

  @screen @real-overlay @38/long-title-scrolls
  Scenario Outline: The card slides in from the side it is nearest, and shows a long title once
    Given "Now playing" is at the "<place>" of the layout "Main"
    When a song with a title too long for the card starts
    Then on stream, "Now playing" slides in from the "<side>"
    And its title waits a moment, scrolls to its end once, then stands still and ends in "…"
    And on stream, "Now playing" tucks away to the "<side>"

    Examples:
      | place        | side  |
      | bottom right | right |
      | top left     | left  |

  @screen @38/overlay-refreshed
  Scenario: Refreshing the overlay while a card is up
    When I play "Paper Boats"
    And 3 seconds pass
    And I refresh the overlay in OBS
    Then on stream, "Now playing" says "Paper Boats"
    And on stream, "Now playing" doesn't move
    When 5 seconds pass
    Then on stream, "Now playing" isn't showing

  @core @38/web-player-songs
  Scenario: Each song in the web player has its own card
    When Epidemic Sound plays in the web player, with no title yet
    Then on stream, "Now playing" isn't showing
    And nothing sent to my overlay has "Epidemic Sound"
    When the web player's site says it plays "Golden Hour"
    Then on stream, "Now playing" says "Golden Hour"
    When 3 seconds pass
    And the web player's site says it plays "Golden Hour" by "Ava Low"
    Then on stream, "Now playing" has:
      | what   | is          |
      | Title  | Golden Hour |
      | Artist | Ava Low     |
    When 5 seconds pass
    Then on stream, "Now playing" isn't showing
    When the web player's site says it plays "Night Bus"
    Then on stream, "Now playing" says "Night Bus"

  @by-hand @to-build @overlays/web-player-songs-for-real
  Scenario: Songs from my own Epidemic Sound account
    Given I am signed in to Epidemic Sound in the web player
    And my overlay is open in OBS
    When I play a few songs one after another
    Then each has its own card in OBS, with its title
    And no card says only "Epidemic Sound"
