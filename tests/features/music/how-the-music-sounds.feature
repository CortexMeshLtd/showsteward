Feature: How the music sounds

  @core @real-sound @36b/volume-levelling @music/levelling-off
  Scenario Outline: Loudness levelling evens songs out
    Given "Loudness levelling" is <levelling>
    And I have the song "Big Room", with:
      | what         | is         |
      | Loudness     | <loudness> |
      | Loudness tag | <tag>      |
    When I play "Big Room"
    And <time> pass
    Then viewers hear "Big Room" at "<level>"
    And "Big Room" was never louder than its file

    Examples: a song with a tag is right from its first note
      | levelling | loudness | tag | time      | level                       |
      | on        | loud     | no  | 5 seconds | the level of my other songs |
      | on        | loud     | yes | 0 seconds | the level of my other songs |
      | on        | loud     | yes | 5 seconds | the level of my other songs |
      | on        | quiet    | no  | 8 seconds | the level of its file       |
      | off       | loud     | no  | 5 seconds | the level of its file       |

  @core @real-sound @36b/pause-play-and-tone @music/stream-volume-at-nothing
  Scenario: Pausing and turning down make no click
    Given my settings are:
      | setting | is |
      | Stream  | 50 |
      | Listen  | 70 |
    And viewers and I hear "First Light" at the same place
    When I press "Pause"
    Then "First Light" fades out quickly
    When I press "Play"
    Then "First Light" carries on from the same place, with nothing missed or heard twice
    When I set "Stream" to "0"
    Then viewers hear nothing
    And I can hear "First Light" at 70
    And there was no click

  @core @real-sound @36b/lowering-and-muting @music/how-far-alerts-lower
  Scenario Outline: The music goes down by <amount> for an alert, and comes back smoothly
    Given "Lower it by" is set to "<amount>"
    And "Fade" is set to "0.5 s"
    And viewers can hear "First Light" at 100
    When an alert lowers the music
    And 0.5 seconds pass
    Then viewers can hear "First Light" at <level>
    When 5 seconds pass
    Then viewers can hear "First Light" at <level>
    When the alert ends
    And 0.5 seconds pass
    Then viewers can hear "First Light" at 100
    And its volume never jumped

    Examples:
      | amount | level |
      | 10%    | 90    |
      | 60%    | 40    |
      | 100%   | 0     |

  @core @real-sound @36b/lost-connection @music/closed-app-fades-out
  Scenario: The music in OBS when ShowSteward goes away
    Given viewers can hear "First Light"
    When OBS loses touch with ShowSteward for 5 seconds
    Then viewers can hear "First Light" without a break
    And it is never heard twice at once
    When ShowSteward crashes
    And 30 seconds pass
    Then viewers can hear "First Light" without a break
    When 1 second passes
    Then "First Light" fades out
    And viewers hear nothing
    When I start ShowSteward
    And I press "Play"
    Then viewers can hear "First Light"
    When I close ShowSteward
    Then "First Light" fades out at once
    And viewers hear nothing
