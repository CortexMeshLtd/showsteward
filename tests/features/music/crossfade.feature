Feature: One track into the next

  @core @9t/crossfade-between-tracks @music/short-track-crossfade
  Scenario Outline: The next track starts before the last one ends
    Given "Crossfade" is set to "<crossfade>"
    And I have these songs:
      | song        | length   |
      | First Light | <length> |
      | Second Wind | 3:00     |
    And "First Light" is playing
    And up next are:
      | song        |
      | Second Wind |
    When "First Light" has <just before> left
    Then viewers can't hear "Second Wind"
    When "First Light" has <left> left
    Then viewers can hear "Second Wind"

    Examples: a short track fades over half of it at most
      | crossfade | length | just before | left       |
      | 4 s       | 3:00   | 5 seconds   | 4 seconds  |
      | 12 s      | 3:00   | 13 seconds  | 12 seconds |
      | 12 s      | 0:10   | 6 seconds   | 5 seconds  |

  @core @music/pause-does-not-hurry-crossfade
  Scenario: Time spent paused doesn't bring the next track in early
    Given "Crossfade" is set to "5 s"
    And "First Light" is playing
    And up next are:
      | song        |
      | Second Wind |
    When "First Light" has 60 seconds left
    And I press "Pause"
    And 10 minutes pass
    Then the music is paused
    When I press "Play"
    And 54 seconds pass
    Then viewers can't hear "Second Wind"
    When 1 second passes
    Then viewers can hear "Second Wind"

  @core @music/last-track-plays-out
  Scenario: The last track isn't faded out when nothing follows it
    Given "Crossfade" is set to "5 s"
    And "Starter music" is off
    And I have these songs:
      | song        | from                  |
      | First Light | the folder "My music" |
    And the music is at 50
    And "First Light" is playing
    And I removed the folder "My music" from ShowSteward
    When "First Light" has 1 second left
    Then viewers can hear "First Light" at 50

  @core @real-sound @36b/crossfade-no-clipping @36b/crossfade-at-track-end @36b/no-crossfade-no-gap @36b/apps-own-player
  Scenario Outline: One track after another, in <where>
    Given I listen to <where>
    And "Crossfade" is set to "2 s"
    And "First Light" is playing
    And up next are:
      | song        | length |
      | Second Wind | 0:20   |
      | Amber       | 0:20   |
      | Low Sun     | 0:20   |
    When I press "Next"
    Then "First Light" fades into "Second Wind" over 2 seconds
    When I set "Crossfade" to "6 s"
    And "Second Wind" ends
    Then "Second Wind" fades into "Amber" over 6 seconds
    When I turn off "Crossfade"
    And "Amber" ends
    Then "Low Sun" begins as "Amber" ends, never both at once
    And there was no silence, and the sound never distorted
    And Windows shows no player for ShowSteward

    Examples:
      | where                    |
      | OBS                      |
      | ShowSteward's own player |

  @core @real-sound @music/old-track-waits-for-next @music/three-quick-skips @music/track-that-never-loads
  Scenario: Skipping to tracks that are slow to load
    Given viewers can hear "First Light" at 100
    And up next are:
      | song        | takes to load |
      | Second Wind | 5 seconds     |
      | Amber       | 5 seconds     |
      | Low Sun     | 5 seconds     |
      | Stuck       | for ever      |
    When I press "Next" 3 times
    And 4 seconds pass
    Then viewers can hear "First Light" at 100
    When 1 second passes
    Then viewers can hear "Low Sun"
    And viewers haven't heard "Second Wind"
    And viewers haven't heard "Amber"
    When I press "Next"
    And 21 seconds pass
    Then ShowSteward is told that "Stuck" didn't load
