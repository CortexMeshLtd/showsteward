Feature: Instant replay

  Background:
    Given OBS's replay buffer is on
    And I have the rule "Replay that", with:
      | what         | is                        |
      | When it runs | My OBS scene changes      |
      | Step         | Save a replay and play it |

  @screen @real-overlay @9h/replay-full-screen
  Scenario: The last moments play again on stream
    When I switch to the scene "Gameplay"
    Then the replay OBS just saved fills the screen on stream
    And its "Replay" tag says "0:00 / 0:10"
    When the replay ends
    Then viewers see my game
    And Activity says 'Replay played on stream · from "Replay that"'

  @by-hand @to-build @obs/replay-looks-right
  Scenario: How the replay comes and goes in OBS
    Given the replay buffer is on in my own OBS
    When a rule plays a replay
    Then it comes in from the left behind a line in my accent colour, with a thin line along the bottom
    And it goes off to the right

  @core @obs/two-replays-in-a-row @obs/replay-skipped @obs/replay-only-saved
  Scenario: Two replays at once, one I skip, and one that is only saved
    Given I have the rule "And that", with:
      | what         | is                        |
      | When it runs | My OBS scene changes      |
      | Step         | Save a replay and play it |
    When I switch to the scene "Gameplay"
    Then the replay of one of the two plays on stream
    When the replay ends
    Then the replay of the other plays on stream
    And it is a recording of its own
    When I press "Skip"
    Then nothing shows on stream
    And Activity says "Replay stopped"
    When I turn off "Play it on stream" for the rule "Replay that"
    And the rule "Replay that" runs
    Then OBS saves a replay
    And nothing shows on stream
    And Activity says "Replay saved"

  @core @9h/replay-buffer-off @obs/replay-that-cant-play
  Scenario Outline: A replay that can't play never covers my game
    When <what is wrong>
    And the rule "Replay that" runs
    And 10 seconds pass
    Then nothing shows on stream
    And Activity has:
      | line   |
      | <line> |

    Examples:
      | what is wrong                                  | line                                                                                                                                                                                          |
      | OBS's replay buffer is off                     | Replay not saved: OBS's replay buffer isn't running, so there is no replay to save. In OBS, click Start Replay Buffer under Controls (turn it on first in Settings › Output › Replay Buffer). |
      | OBS records in "HEVC"                          | Replay saved but not played: OBS recorded the replay as HEVC (H.265) video, which the overlay can't play. In OBS, choose an H.264 or AV1 video encoder under Settings › Output › Recording.   |
      | OBS records in ".flv"                          | Replay saved but not played: OBS saved the replay as a .flv file, which the overlay can't play. In OBS, choose MP4, Hybrid MP4 or MKV under Settings › Output › Recording › Recording Format. |
      | I hide "Effects" in the layout "Main"          | Replay saved but not played · Not shown: the Main layout hides effects from commands and rewards. The replay is in OBS's recording folder.                                                    |
      | the file "Replay 2026-12-18.mp4" can't be read | Replay saved but not played: ShowSteward can't read the replay OBS saved (Replay 2026-12-18.mp4). Check OBS's recording folder.                                                               |
      | my overlay isn't open in OBS                   | Replay saved but not played: No overlay page was open in OBS. Check that the scene on air holds its layout's source. The replay is in OBS's recording folder.                                 |

  @screen @real-overlay @9h/alert-over-replay
  Scenario Outline: An alert plays in front of a replay
    Given "Alerts and full-screen effects share the screen" is <on or off>
    When the rule "Replay that" runs
    And Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays in front of the replay

    Examples:
      | on or off |
      | off       |
      | on        |

  @core @obs/replay-with-its-sound
  Scenario Outline: The music makes room for a replay's own sound
    Given viewers can hear "Tidewater" at 45
    And "With its sound (music is lowered while it plays)" is <on or off>
    When the rule "Replay that" runs
    Then the music is <how loud>
    When the replay ends
    Then viewers can hear "Tidewater" at 45

    Examples:
      | on or off | how loud |
      | on        | lowered  |
      | off       | at 45    |
