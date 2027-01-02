Feature: The OBS panel

  @screen @2a/obs-closed-panel @obs/closed-pill-colour
  Scenario: OBS being closed only matters while I need it
    Given OBS is connected
    And I am not live
    When OBS closes
    And 5 seconds pass
    And I open the dashboard
    Then the OBS panel is right of Chat, above Activity
    And the OBS panel says:
      | words                       |
      | Not found                   |
      | OBS is not open.            |
      | See the message at the top. |
    And the dashboard says "ShowSteward can't find OBS"
    And I can press "Try now"
    And the pill at the top says "OBS closed" in grey
    When I start a rehearsal
    Then the pill at the top says "OBS not found" in amber
    When I end the rehearsal
    Then the pill at the top says "OBS closed" in grey
    When my stream starts
    Then the pill at the top says "OBS not found" in amber

  @screen @2a/obs-closed-while-live
  Scenario: OBS closes during a rehearsal
    Given OBS is connected
    And I started a rehearsal
    When OBS closes
    And 5 seconds pass
    Then the pill at the top says "OBS not found" in amber
    And Diagnostics says "Alerts can't reach your stream until it is open"
    When I end the rehearsal
    And 5 seconds pass
    Then the pill at the top says "OBS closed" in grey

  @screen @obs/not-connecting-on-the-panel
  Scenario: The panel says it was me who switched it off
    Given "Connect when ShowSteward starts" is off
    When I open the dashboard
    Then the OBS panel says "Not connecting" in grey
    And the OBS panel says "The OBS connection is switched off in ShowSteward's settings."
    And I can press "Connect to OBS"

  @screen @2a/recording-time-counts @obs/recording-paused
  Scenario: The recording's time counts, pauses and goes
    Given OBS is connected
    And the dashboard is open
    When OBS starts recording
    And 5 seconds pass
    Then the OBS panel says that it has recorded for "0:00:05"
    When 60 seconds pass
    Then the OBS panel says that it has recorded for "0:01:05"
    When OBS pauses the recording
    And 5 seconds pass
    Then the OBS panel says "REC paused"
    And the OBS panel says that it has recorded for "0:01:05"
    When OBS stops recording
    Then the OBS panel doesn't say "REC"

  @screen @2a/details-figures @2a/closed-panel-is-header @obs/figures-keep-up
  Scenario: The details show how the stream is doing
    Given I have been live for 2 hours
    And my overlay is open in OBS
    And I made the OBS panel taller
    When I press "Details" on "OBS"
    Then the OBS panel has the figures:
      | figure      |
      | Bitrate     |
      | Dropped     |
      | FPS         |
      | CPU         |
      | Encoder lag |
      | Render lag  |
    And the OBS panel says:
      | words                              |
      | "Mic/Aux" live                     |
      | Overlay (Main) and Music connected |
    And the OBS panel says the free disk space, the OBS version and how long I have been live
    When OBS has new figures
    Then the OBS panel has them within a few seconds
    When I press "Details" on "OBS"
    Then only the header of the OBS panel is left
    When I press "Details" on "OBS"
    Then the OBS panel is as tall as I made it

  @screen @obs/microphone-line
  Scenario Outline: The panel says how my microphone is
    Given the scene on air is "Gameplay"
    And the mixer is <mixer>
    And <how it is>
    And the dashboard is open
    When I press "Details" on "OBS"
    Then the OBS panel says '<words>'

    Examples:
      | mixer | how it is                                         | words                             |
      | off   | the source "Mic/Aux" isn't muted in OBS           | "Mic/Aux" live                    |
      | off   | the source "Mic/Aux" is muted in OBS              | "Mic/Aux" muted                   |
      | off   | the source "Mic/Aux" isn't in the scene on air    | No microphone in the scene on air |
      | off   | OBS has no microphone                             | No microphone found in OBS        |
      | on    | "Microphone" is silent in "Gameplay" in the mixer | "Mic/Aux" not in this scene       |
      | on    | "Microphone" is muted in the mixer                | "Mic/Aux" muted                   |
      | on    | "Microphone" isn't muted in the mixer             | "Mic/Aux" live                    |

  @screen @2a/summary-beside-music @obs/summary-while-streaming @obs/summary-swaps-and-goes
  Scenario: The panel uses the room it has
    Given OBS is connected
    And the scene on air is "Gameplay"
    And the dashboard is open
    When I put the OBS panel beside the Music panel
    Then the OBS panel says:
      | words                           |
      | Gameplay                        |
      | Not recording                   |
      | Not streaming · 60 fps · CPU 5% |
    And the scene menu is on the OBS panel
    When my stream starts
    And the source "Mic/Aux" is muted in OBS
    Then the OBS panel says how long I have been live and how much is dropped
    And a red line on the OBS panel says that my microphone is muted
    When I put the OBS panel back in the column
    Then only the header of the OBS panel is left
    And the OBS panel says "Gameplay"
