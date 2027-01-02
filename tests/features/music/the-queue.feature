Feature: The queue

  @core @35/albums-ticked-and-queued
  Scenario: My queue, from adding to it to clearing it
    Given "Tidewater" is playing
    And up next are:
      | song       |
      | Glasshouse |
    And "Amber" is excluded
    When I choose "Play next" for these songs:
      | song      |
      | Low Tide  |
      | High Tide |
    Then up next are:
      | song       |
      | Low Tide   |
      | High Tide  |
      | Glasshouse |
    When I choose "Play next" in the menu of "Low Sun"
    And I choose "Add to queue" in the menu of "Amber"
    Then up next are:
      | song       |
      | Low Sun    |
      | Low Tide   |
      | High Tide  |
      | Glasshouse |
      | Amber      |
    And "Amber" is excluded
    When I move "Glasshouse" above "Low Sun"
    Then up next are:
      | song       |
      | Glasshouse |
      | Low Sun    |
      | Low Tide   |
      | High Tide  |
      | Amber      |
    When I save the queue as the playlist "Thursday stream"
    Then the playlist "Thursday stream" has:
      | song       |
      | Tidewater  |
      | Glasshouse |
      | Low Sun    |
      | Low Tide   |
      | High Tide  |
      | Amber      |
    When I press "Clear queue"
    Then nothing is up next
    And viewers can hear "Tidewater"

  @screen @35/now-row-and-played-tab
  Scenario: The Queue page, from what is playing to clearing it
    Given it is "Thursday 20:10"
    And 2 songs have played
    And "Tidewater" is playing
    And 3 songs are up next
    When I open the Queue page
    Then the page says:
      | words          |
      | Now: Tidewater |
      | Up next · 3    |
      | Played · 2     |
    And "Now: Tidewater" has no "Play"
    When I press "Save as playlist"
    Then "Name" has the words "Thursday stream"
    When I type "Cosy evening" in "Name"
    And I press "Save playlist"
    Then I am told "Saved as Cosy evening"
    When I press "Clear"
    Then I am asked "Clear the queue?"
    And the page says "Up next · 3"
    When I answer "Clear queue"
    Then nothing is up next

  @screen @music/many-removed-from-queue-undone
  Scenario Outline: One Undo puts back what I took out of the queue: <how many>
    Given 40 songs are up next
    And I am on the Queue page
    When I tick the songs <first> to <last>
    And I press "Remove from queue"
    Then the page says "Up next · <left>"
    When I press "Undo"
    Then up next are the same 40 songs, in the same order

    Examples:
      | how many | first | last | left |
      | one      | 5     | 5    | 39   |
      | two      | 1     | 2    | 38   |
      | thirty   | 1     | 30   | 10   |

  @screen @music/track-list-copied
  Scenario: What I played this stream, and a list of it to paste
    Given I am live
    And what has played this stream is:
      | time  | song        | artist    | from          | note        |
      | 19:05 | Golden Hour | Ana Lune  | Moonlit Music |             |
      | 19:03 | Low Sun     | Nora Vale | Stream music  |             |
      | 19:03 | Low Tide    | Nora Vale | Stream music  | passed over |
      | 19:01 | Amber       | Kato      | Stream music  |             |
    And the Studio is 1600 by 1000
    When I open the Queue page
    Then "Played" is beside "Up next"
    When the Studio is 1500 by 1000
    Then "Played" isn't beside "Up next"
    When I choose "Played · 4"
    Then the page says "Played this stream"
    And "Golden Hour" has no "Play"
    When I press "Copy track list"
    Then I am told "Track list copied"
    And I have copied these lines:
      | line                         |
      | 19:05 Ana Lune - Golden Hour |
      | 19:03 Nora Vale - Low Sun    |
      | 19:01 Kato - Amber           |
    When my stream ends
    Then the page says "Played since ShowSteward started"
