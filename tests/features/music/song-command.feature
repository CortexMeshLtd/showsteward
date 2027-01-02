Feature: Viewers ask what song it is

  Background:
    Given I have these songs:
      | song        | artist          | label          |
      | First Light | Northern Arcade | Play on stream |
      | Hollow Log  |                 | Play on stream |
      | Quiet Hours | Northern Arcade | Do not stream  |

  @core @9t/song-in-chat @music/song-asked-twice @music/song-asked-again-later @music/song-without-artist
  Scenario: !song names the track, once in 10 seconds
    Given my music is in every scene in OBS
    When Kettle_Kat says "!song" in chat
    Then ShowSteward says "No music is playing on stream right now." in chat
    When I play "First Light"
    And 10 seconds pass
    And Kettle_Kat says "!song" in chat
    Then ShowSteward says "Now playing: First Light by Northern Arcade" in chat
    When 9 seconds pass
    And Rookwood says "!song" in chat
    Then nothing is said in chat
    When 1 second passes
    And I play "Hollow Log"
    And Rookwood says "!song" in chat
    Then ShowSteward says "Now playing: Hollow Log" in chat

  @core @music/song-with-nothing-on-stream
  Scenario: !song when viewers can't hear any music
    Given my music is in every scene in OBS
    When I play "Quiet Hours"
    And Kettle_Kat says "!song" in chat
    Then ShowSteward says "No music is playing on stream right now." in chat
    When I play "First Light"
    And 10 seconds pass
    And Kettle_Kat says "!song" in chat
    Then ShowSteward says "Now playing: First Light by Northern Arcade" in chat
    When I press "Pause"
    And 10 seconds pass
    And Kettle_Kat says "!song" in chat
    Then ShowSteward says "No music is playing on stream right now." in chat
    When I press "Play"
    And I turn off "Send music to stream"
    And 10 seconds pass
    And Kettle_Kat says "!song" in chat
    Then ShowSteward says "No music is playing on stream right now." in chat
