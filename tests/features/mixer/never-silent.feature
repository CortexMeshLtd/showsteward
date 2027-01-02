Feature: The mixer never leaves me silent

  Background:
    Given the mixer is on
    And the mixer stands in for these in OBS:
      | source        |
      | Mic/Aux       |
      | Desktop Audio |

  @core @90/never-silent
  Scenario: Whatever stops the mixer, viewers hear me within 2 seconds
    When the mixer's own program ends
    And 2 seconds pass
    Then the source "Mic/Aux" isn't muted in OBS
    When the mixer's own program starts again
    Then the source "Mic/Aux" is muted in OBS
    And viewers can hear "Microphone"
    When OBS unloads ShowSteward Mix
    And 2 seconds pass
    Then the source "Mic/Aux" isn't muted in OBS
    And ShowSteward asks OBS to load ShowSteward Mix again
    When OBS loads ShowSteward Mix
    Then viewers can hear "Microphone"
    When OBS closes
    And OBS opens
    And OBS loads ShowSteward Mix
    Then viewers can hear "Microphone"

  @core @mixer/stopped-and-started-again @mixer/alerts-and-music-go-on
  Scenario: The mixer can't come back by itself, and nothing is lost or heard twice
    Given viewers can hear "Tidewater" at 45
    When the mixer's own program ends and can't start again
    And 2 seconds pass
    Then the source "Mic/Aux" isn't muted in OBS
    And viewers hear "Tidewater" only once
    When Kettle_Kat follows me
    Then viewers hear the follow alert only once
    When I press "Start it again" 2 times, and it doesn't work
    Then the source "Mic/Aux" isn't muted in OBS
    When I press "Start it again", and it works
    And SubSam subscribes at tier 1
    Then viewers hear the sub alert only once
    And viewers hear "Tidewater" only once
    And viewers can hear "Microphone"
    And Activity has:
      | line                                                      |
      | The mixer is running again                                |
      | The mixer stopped, so OBS is using your own sources again |

  @core @mixer/mix-deleted-in-obs
  Scenario: I delete ShowSteward Mix in OBS
    When I delete ShowSteward Mix from every scene in OBS
    Then the source "Mic/Aux" isn't muted in OBS
    And ShowSteward Mix is in none of my scenes
    When I press "Start it again", and it works
    Then ShowSteward Mix is in every scene

  @core @mixer/app-crashes-sound-goes-on @mixer/app-and-mixer-both-gone
  Scenario: ShowSteward crashes, alone and with the mixer
    When ShowSteward crashes
    Then viewers can hear "Microphone"
    When I start ShowSteward
    Then viewers can hear "Microphone"
    When ShowSteward crashes
    And the mixer's own program ends
    And I start ShowSteward
    And 2 seconds pass
    Then the source "Mic/Aux" isn't muted in OBS
    When the mixer's own program starts again
    Then the source "Mic/Aux" is muted in OBS
    And viewers can hear "Microphone"
    When I turn off the mixer
    Then the source "Mic/Aux" isn't muted in OBS

  @core @90/quit-while-on @mixer/windows-shuts-down
  Scenario Outline: Closing with the mixer on
    Given "Microphone" is at 82 in the mixer
    When <it closes>
    Then the source "Mic/Aux" isn't muted in OBS before the mixer stops
    When I start ShowSteward
    Then the mixer is on
    And "Microphone" is at 82 in the mixer

    Examples:
      | it closes           |
      | I close ShowSteward |
      | Windows shuts down  |

  @core @mixer/unmuted-by-hand-left-alone
  Scenario: I unmute one of my own sources myself
    When the source "Desktop Audio" isn't muted in OBS
    And the mixer's own program ends
    And the mixer's own program starts again
    Then the source "Mic/Aux" is muted in OBS
    And the source "Desktop Audio" isn't muted in OBS
    When I turn off the mixer
    And I turn on the mixer
    Then the source "Desktop Audio" is muted in OBS

  @core @mixer/mix-silent-in-obs
  Scenario Outline: ShowSteward Mix can't be heard in OBS
    When I <silence it> in OBS
    Then the mixer says:
      | words                                                                                    |
      | "ShowSteward Mix" is muted or turned right down in OBS, so viewers don't hear the mixer. |
    When ShowSteward Mix can be heard again in OBS
    Then the mixer says nothing

    Examples:
      | silence it                            |
      | mute ShowSteward Mix                  |
      | turn ShowSteward Mix all the way down |
