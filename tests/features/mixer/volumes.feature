Feature: Volumes in the mixer

  Background:
    Given the mixer is on
    And the mixer has:
      | sound         | volume |
      | Microphone    | 80     |
      | Game          | 80     |
      | Alerts        | 80     |
      | Music         | 80     |
      | Effect sounds | 80     |

  @core @90/volumes-and-mutes
  Scenario Outline: Each sound has its own volume and its own mute
    When I set "<sound>" to 60 in the mixer
    Then viewers can hear "<sound>" at 60
    And viewers can hear every other sound at 80
    When I mute "<sound>" in the mixer
    Then viewers can't hear "<sound>"
    And the meter of "<sound>" is empty
    And viewers can hear every other sound at 80
    When I unmute "<sound>" in the mixer
    Then viewers can hear "<sound>" at 60

    Examples:
      | sound      |
      | Microphone |
      | Game       |
      | Alerts     |
      | Music      |

  @core @mixer/alerts-are-alert-sounds @mixer/effects-under-alerts
  Scenario: Alerts and effects have one volume each, wherever I move it
    When I set "Alerts" to 55 in the mixer
    And I set "Effect sounds" to 35 in the mixer
    Then "Alert sounds" is set to "55"
    And "Effect sounds" is set to "35"
    When ShowSteward restarts
    Then "Alerts" is at 55 in the mixer
    And "Effect sounds" is at 35 in the mixer
    When I turn off the mixer
    Then "Alert sounds" is set to "55"

  @core @mixer/music-is-player-volume
  Scenario: The music has one volume, wherever I move it
    When I set "Music" to 33 in the mixer
    Then the music is at 33
    When I turn the music up to 70
    Then "Music" is at 70 in the mixer
    And viewers can hear "Music" at 70

  @core @mixer/effects-muted-with-alerts @mixer/alert-volumes-without-mixer
  Scenario: Muting Alerts mutes the effects, and both have a volume with no mixer
    Given I have the command "!bonk", with:
      | what  | is    |
      | Sound | #bonk |
    When I mute "Alerts" in the mixer
    And Kettle_Kat follows me
    And Kettle_Kat says "!bonk" in chat
    Then Kettle_Kat's follow alert plays
    And the command "!bonk" runs
    And viewers can't hear "#bonk"
    And viewers can't hear "Kettle_Kat's follow alert"
    When all the alerts have played
    And I unmute "Alerts" in the mixer
    And I turn off the mixer
    And I set "Alert sounds" to "0"
    And I set "Effect sounds" to "20"
    And Rookwood follows me
    And Rookwood says "!bonk" in chat
    Then viewers can hear "#bonk" at 20
    And viewers can't hear "Rookwood's follow alert"

  @core @mixer/lower-while-i-talk
  Scenario: The game is set to make room for my voice
    Given "Lower it while I talk" is off for every sound in the mixer
    When I turn on "Lower it while I talk" for "Game" in the mixer
    And I speak
    Then the mixer lowers "Game" by 50%
    And the mixer lowers no other sound
