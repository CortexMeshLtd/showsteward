Feature: Alert sounds

  @screen @2b/mute-alert-sounds
  Scenario: Muting alert sounds
    Given the follow alert has:
      | what   | is  |
      | Volume | 100 |
    And I have the animation "Big horn", with the sound "Airhorn" set to "Play anyway"
    And I have the command "!airhorn", with:
      | what              | is       |
      | Play an animation | Big horn |
    And the dashboard is open
    When I turn on "Mute alert sounds"
    And Kettle_Kat follows me
    Then viewers see "Kettle_Kat"
    And viewers hear nothing
    When all the alerts have played
    And Rookwood says "!airhorn" in chat
    Then viewers can hear "Airhorn"
    When all the alerts have played
    And I turn off "Mute alert sounds"
    And SubSam follows me
    Then viewers can hear "Soft chime" at 100

  @screen @alerts/alert-sounds-turned-down
  Scenario: Turning alert sounds down
    Given the follow alert has:
      | what   | is  |
      | Volume | 100 |
    When I open the Mixer page
    And I set "Alert sounds volume" to "30"
    And VipVera follows me
    Then viewers can hear "Soft chime" at 30

  @core @2b/alert-sounds-volume-kept
  Scenario: Muting without the dashboard, and what a restart keeps
    Given I have the rule "Quiet please", with:
      | what         | is                |
      | What it does | Mute alert sounds |
    When I press "Mute alert sounds" on "my deck"
    Then "Mute alert sounds" is on
    When I press "Mute alert sounds" on "my deck"
    Then "Mute alert sounds" is off
    When the rule "Quiet please" runs
    Then "Mute alert sounds" is on
    When I set "Alert sounds" to "30"
    And I set "Effect sounds" to "60"
    And ShowSteward restarts
    Then my settings are:
      | setting           | is |
      | Alert sounds      | 30 |
      | Effect sounds     | 60 |
      | Mute alert sounds | on |

  @core @alerts/music-dips-for-alert-sound
  Scenario: The music makes room for an alert only when it has a sound to hear
    Given music is playing
    And the music is at 100
    And "Lower music during alerts" is on
    And "Lower it by" is set to "60%"
    When Kettle_Kat follows me
    Then the music is at 40
    When Kettle_Kat's follow alert finishes
    Then the music is at 100
    When I turn on "Mute alert sounds"
    And Rookwood follows me
    Then Rookwood's follow alert plays
    And the music is at 100
    When all the alerts have played
    And I turn off "Mute alert sounds"
    And I change the cheer alert to have:
      | what  | is       |
      | Sound | No sound |
    And SubSam cheers 100 bits
    Then SubSam's cheer alert plays
    And the music is at 100

  @core @alerts/own-sound-file-plays
  Scenario: An alert with my own sound file, and one whose file has gone
    Given I have the file "Door bell"
    And the follow alert has:
      | what  | is        |
      | Sound | Door bell |
    When Kettle_Kat follows me
    Then viewers can hear "Door bell"
    When I change the follow alert to have:
      | what  | is                |
      | Sound | The theme's sound |
    And I delete the file "Door bell"
    And I change the cheer alert to have:
      | what  | is        |
      | Sound | Door bell |
    Then I am told "That sound file is no longer in your media library. Choose another sound, or No sound."
    And the cheer alert has:
      | what  | is                |
      | Sound | The theme's sound |

  @screen @alerts/volumes-on-mixer-page
  Scenario: Where the two volumes are with the mixer off
    Given "Mixer" is off
    When I open the Mixer page
    Then the list "Alert and effect sounds" has:
      | volume  |
      | Alerts  |
      | Effects |

  @by-hand @alerts/alerts-by-eye-and-ear
  Scenario: My alerts on a real stream, by eye and ear
    Given I am live
    And my overlay is open in OBS
    And "Alert sounds" is set to "100"
    And I have the command "!wave", with:
      | what              | is         |
      | Play an animation | Second pop |
    When I put the theme "Neon" on stream
    And I send a test follow
    Then a card that glows plays in OBS
    When I set "Alert sounds" to "30"
    And I send a test follow
    Then the chime in OBS is clearly quieter than it was at 100
    When Kettle_Kat says "!wave" in chat
    Then the animation "Second pop" plays
    When I open the cheer alert
    And I press "Use another…"
    And I choose "Fanfare"
    And I press "Listen"
    Then I can hear "Fanfare" only from "my speakers"
