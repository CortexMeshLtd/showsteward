Feature: Switching the mixer on and off

  @screen @90/first-set-up @mixer/page-and-panel-together
  Scenario: Switching the mixer on, and one mixer in every window
    Given OBS has the scenes:
      | scene    | sources                            |
      | Gameplay | Mic/Aux, Desktop Audio, Voice chat |
      | BRB      | Mic/Aux, Desktop Audio             |
    And the source "Voice chat" is muted in OBS
    And the mixer has never been on
    And these programs are open:
      | program   |
      | Minecraft |
    And the Mixer panel is on my dashboard
    When I open the Mixer page
    And I choose "Shure MV7+" for "1. Your microphone"
    And I choose "Minecraft" for "2. Your game"
    And I press "Switch the mixer on"
    Then ShowSteward Mix is in every scene
    And the source "Mic/Aux" is muted in OBS
    And the source "Desktop Audio" is muted in OBS
    And nothing else changes in OBS
    When I set "Game, volume" to "60"
    Then viewers can hear "Minecraft" at 60
    And the Mixer panel has "Game" at 60

  @core @90/off-puts-obs-back @mixer/never-heard-twice
  Scenario: On without a gap or an echo, and off with everything back
    Given OBS has the scenes:
      | scene    | sources                            |
      | Gameplay | Mic/Aux, Desktop Audio, Voice chat |
    And the source "Voice chat" is muted in OBS
    When I turn on the mixer
    Then the source "Mic/Aux" isn't muted in OBS
    And the mixer is silent
    When OBS loads ShowSteward Mix
    Then the source "Mic/Aux" is muted in OBS before the mixer is heard
    When I turn off the mixer
    Then the source "Mic/Aux" isn't muted in OBS
    And the source "Desktop Audio" isn't muted in OBS
    And the source "Voice chat" is muted in OBS
    And ShowSteward Mix is in none of my scenes

  @core @mixer/sliders-back-for-closed-game
  Scenario: A game I closed has its volume in Windows back when I open it again
    Given the mixer is on
    And "Minecraft" is my game in the mixer
    And Windows has "Minecraft" at 100
    When I set "Game" to 40 in my headphones
    Then Windows has "Minecraft" at 40
    When I close the program "Minecraft"
    And I turn off the mixer
    And I open the program "Minecraft"
    Then Windows has "Minecraft" at 100

  @core @mixer/headphones-kept-for-next-time
  Scenario: What I hear is as I had it when the mixer goes on again
    Given the mixer is on
    And "Minecraft" is my game in the mixer
    And Windows has "Minecraft" at 100
    When I set "Game" to 40 in my headphones
    And I turn off the mixer
    Then Windows has "Minecraft" at 100
    When I turn on the mixer
    Then Windows has "Minecraft" at 40

  @core @mixer/mix-kept-as-i-set-it
  Scenario: The mix and the music come back as I had them in OBS
    Given I keep the music out of the scene "BRB"
    When I turn on the mixer
    Then "Music" is off for "BRB" in the mixer
    When the source "ShowSteward Mix" has in OBS:
      | what        | is     |
      | Volume      | −6 dB  |
      | Sync offset | −40 ms |
    And I turn off the mixer
    Then the source "ShowSteward Music" isn't in the scene "BRB"
    When I turn on the mixer
    Then the source "ShowSteward Mix" has in OBS:
      | what        | is     |
      | Volume      | −6 dB  |
      | Sync offset | −40 ms |

  @core @mixer/off-with-obs-closed
  Scenario: Switching the mixer off while OBS is closed
    Given the mixer is on
    And the mixer stands in for these in OBS:
      | source  |
      | Mic/Aux |
    And OBS is closed
    When I turn off the mixer
    Then I am told "The mixer is off. Your own sources are unmuted as soon as OBS is open again."
    When OBS opens
    Then the source "Mic/Aux" isn't muted in OBS

  @core @mixer/obs-wont-unmute
  Scenario: OBS won't give my own sources back
    Given the mixer is on
    And OBS refuses to unmute "Mic/Aux"
    When I turn off the mixer
    Then the mixer is on
    And viewers can hear "Microphone"
    And I am told "OBS didn't unmute your own sources, so the mixer stays on. Try again."

  @core @mixer/cant-switch-on @mixer/not-on-a-mac
  Scenario Outline: The mixer can't go on
    Given <what is so>
    When I turn on the mixer
    Then the mixer is off
    And my scenes in OBS are as they were
    And I am told "<words>"
    When I set "Effect sounds" to "20"
    Then "Effect sounds" is set to "20"

    Examples:
      | what is so                      | words                                                                                                 |
      | OBS never loads ShowSteward Mix | OBS didn't load ShowSteward Mix, so nothing was changed. Try again, or start OBS again first.         |
      | OBS is closed                   | The mixer goes through OBS. OBS is not open. Open OBS. ShowSteward connects by itself when it starts. |

    @mac
    Examples:
      | what is so                      | words                                                                                                 |
      | I use ShowSteward on a Mac      | The mixer is for Windows for now.                                                                     |

  @core @mixer/settings-file-switches-nothing
  Scenario: Settings from another PC switch nothing on
    Given the mixer is off
    And "Microphone" is muted in the mixer
    And I have the file "Stream PC.showsteward", with:
      | what       | is |
      | The mixer  | on |
      | Microphone | on |
    When I bring in the file "Stream PC.showsteward"
    Then the mixer is off
    And "Microphone" is muted in the mixer
