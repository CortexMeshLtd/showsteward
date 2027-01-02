Feature: The Mixer page

  @screen @mixer/three-steps-first @mixer/bar-moves-as-i-speak @mixer/first-game-never-guessed
  Scenario: The mixer starts off, with three steps
    Given the mixer has never been on
    And these programs are open:
      | program       |
      | Minecraft     |
      | Spotify       |
      | Google Chrome |
    When I open the Mixer page
    Then "Mixer" is under "Sound" in the Studio's menu
    And the page has the parts:
      | part                |
      | 1. Your microphone  |
      | 2. Your game        |
      | 3. Already in there |
    And the page says 'Muted in OBS while the mixer is on: "Mic/Aux" and "Desktop Audio".'
    And "2. Your game" is set to "Choose your game…"
    And I can choose "Minecraft (javaw.exe)" for "2. Your game"
    And I can choose "Browse for a program…" for "2. Your game"
    When I choose "Shure MV7+" for "1. Your microphone"
    And I speak
    Then the bar under "1. Your microphone" moves
    And the mixer is silent

  @screen @mixer/sliders-on-the-page @mixer/sliders-on-the-panel @mixer/muted-on-one-unmuted-on-other @mixer/alert-sliders-without-mixer
  Scenario Outline: The page and the dashboard's panel follow what is changed somewhere else
    Given the mixer is on
    And the Mixer panel is on my dashboard
    And <where I look>
    When these are changed in another window:
      | sound      | volume |
      | Microphone | 60     |
      | Game       | 50     |
      | Alerts     | 80     |
      | Effects    | 20     |
      | Music      | 30     |
    Then the sliders are at:
      | sound      | volume |
      | Microphone | 60     |
      | Game       | 50     |
      | Alerts     | 80     |
      | Effects    | 20     |
      | Music      | 30     |
    When I press "Mute Game" on my deck
    Then I can press "Unmute Game"
    When I press "Mute Game" on my deck
    Then I can press "Mute Game"
    When I turn off the mixer
    Then the sliders are at:
      | sound   | volume |
      | Alerts  | 80     |
      | Effects | 20     |

    Examples:
      | where I look           |
      | I am on the Mixer page |
      | the dashboard is open  |

  @screen @mixer/games-are-remembered @mixer/what-can-be-chosen @mixer/dot-shows-which-is-open
  Scenario: My games on the page
    Given the mixer is on
    And my games in the mixer are:
      | game          |
      | Minecraft     |
      | Hollow Knight |
    And these programs are open:
      | program       |
      | Minecraft     |
      | Hollow Knight |
      | Google Chrome |
      | OBS           |
    And the program "Discord" is open and silent
    And the capture card "Elgato HD60 X" is plugged in
    And I am on the Mixer page
    When I look at "Game" in the mixer
    And I close the program "Minecraft"
    Then the list "Your games" has:
      | game          | says     |
      | Minecraft     | Not open |
      | Hollow Knight | Open now |
    And the dot of "Hollow Knight" is lit
    And the dot of "Minecraft" isn't lit
    When I press "Choose a game"
    Then the menu has:
      | choice                        |
      | Google Chrome Playing         |
      | Discord                       |
      | A capture card: Elgato HD60 X |
      | Another input: Shure MV7+     |
      | Another input: Rode NT-USB    |
      | Browse for a program…         |
    When I press "Browse for a program…"
    And I choose the file "Blocks.exe"
    Then the list "Your games" has:
      | game          | says     |
      | Blocks        | Not open |
      | Minecraft     | Not open |
      | Hollow Knight | Open now |

  @screen @mixer/one-program-one-sound @mixer/new-program-joins-the-list @mixer/sound-needs-a-name
  Scenario: Adding a sound, and giving it a name
    Given the mixer is on
    And I follow "Spotify" on Music's Sources page
    And these programs are open:
      | program       |
      | Google Chrome |
      | Spotify       |
    And I am on the Mixer page
    When I press "Add a sound"
    Then "Google Chrome" is in the list
    And "Spotify" isn't in the list
    When I go to "Google Chrome" in the menu with the keyboard
    And I open the program "Discord"
    Then "Discord" is last in the list, and nothing else has moved
    And the keyboard is on "Google Chrome"
    When I choose "Google Chrome"
    And I rename "Google Chrome" to "" in the mixer
    Then the page says "Give it a name."
    And "Google Chrome" is in the mixer

  @screen @mixer/followed-app-links-back
  Scenario: An app I follow leads back to Music's Sources page
    Given the mixer is on
    And I follow "Spotify" on Music's Sources page
    And I am on the Mixer page
    When I look at "Music" in the mixer
    And I press "Sources" on "Spotify"
    Then the Sources page opens

  @screen @mixer/new-microphone-joins-the-list
  Scenario: A microphone I plug in is there to choose
    Given the mixer is on
    And I am on the Mixer page
    When I plug in "Wave:3"
    Then I can choose "Wave:3" for "Where it comes from"
    When I unplug "Wave:3"
    Then I can't choose "Wave:3" for "Where it comes from"

  @screen @90/portrait-and-narrow @mixer/room-for-twelve
  Scenario Outline: Everything on the page can be reached, with room for 12 sounds
    Given the mixer has 11 sounds
    And <the window>
    When I open the Mixer page
    Then nothing is cut off
    And I can press every button and slider on the page
    And I can press "Add a sound"
    When I add "Discord" to the mixer
    Then the page says "Discord"
    And nothing is cut off
    And I can't press "Add a sound"
    When I press "Scenes"
    Then nothing is cut off
    And I can press every button and slider on the page

    Examples:
      | the window                          |
      | the Studio is 1000 by 768           |
      | the Studio is on a portrait monitor |

  @screen @mixer/fine-tune-every-number @mixer/back-to-the-voice
  Scenario: Every number in Fine-tune moves, and goes back
    Given the mixer is on
    And my voice is "Clear"
    And I am on the Mixer page
    When I press "Fine-tune…"
    And I move the sliders:
      | slider          | to      |
      | Low cut         | 120 Hz  |
      | Bass            | +4.5 dB |
      | Middle          | −3 dB   |
      | Treble          | +6 dB   |
      | Silence under   | Off     |
      | Richness        | 80%     |
      | Soften S sounds | 10%     |
      | Evenness        | 90%     |
    Then these say:
      | what            | says    |
      | Low cut         | 120 Hz  |
      | Bass            | +4.5 dB |
      | Middle          | −3 dB   |
      | Treble          | +6 dB   |
      | Silence under   | Off     |
      | Richness        | 80%     |
      | Soften S sounds | 10%     |
      | Evenness        | 90%     |
    When I press "Back to Clear"
    Then these say:
      | what            | says    |
      | Low cut         | 90 Hz   |
      | Bass            | −1.5 dB |
      | Middle          | +1.5 dB |
      | Treble          | +3 dB   |
      | Silence under   | −55 dB  |
      | Richness        | 20%     |
      | Soften S sounds | 40%     |
      | Evenness        | 50%     |
    And I can't press "Back to Clear"

  @screen @mixer/recording-says-so
  Scenario Outline: The button says what is going on
    Given the mixer is on
    And I am on the Mixer page
    When I press "<button>"
    Then the page says "<words>"
    And I can't press "<other>"
    When I press "Stop"
    Then I can press "<other>"

    Examples:
      | button                      | words                        | other                       |
      | Record 5 seconds and listen | Recording… say something     | Preview mix                 |
      | Preview mix                 | Recording what viewers hear… | Record 5 seconds and listen |

  @screen @mixer/stopped-on-the-page @mixer/mix-silent-on-the-page @mixer/headphones-unplugged-said @mixer/effects-muted-said
  Scenario: The page says what viewers and I would miss
    Given the mixer is on
    And "Listen on" is set to "Headphones (Arctis Nova)"
    And I am on the Mixer page
    When I unplug "Headphones (Arctis Nova)"
    Then the page says "Your headphones aren't plugged in, so you hear it on the default device."
    When I plug in "Headphones (Arctis Nova)"
    And I press "Mute" on "Alerts"
    Then the page doesn't say "Your headphones aren't plugged in, so you hear it on the default device."
    And "Effect sounds" says "Muted with Alerts"
    When the source "ShowSteward Mix" is muted in OBS
    Then the page says:
      | words                                                                                    |
      | Viewers may not hear the mixer                                                           |
      | "ShowSteward Mix" is muted or turned right down in OBS, so viewers don't hear the mixer. |
    When the mixer's own program ends and can't start again
    Then the page says:
      | words                                                                          |
      | The mixer stopped, so OBS is using your microphone directly                    |
      | Viewers can hear you. Game sound and alerts are back on their own sources too. |
    When I press "Start it again"
    Then I am told "The mixer didn't start"
    And I can press "Start it again"

  @screen @mixer/scenes-without-the-mix @mixer/says-whose-mix
  Scenario: The page names the scenes without the mix, and the game whose mix it is
    Given OBS has the scenes:
      | scene    |
      | Gameplay |
      | BRB      |
    And the scene on air is "BRB"
    And the mixer is on
    And I have the game "Blocks"
    And I am on the Mixer page
    When I delete ShowSteward Mix from "BRB" in OBS
    Then the page says:
      | words                              |
      | "BRB" doesn't have ShowSteward Mix |
    And I can press "Put it in"
    And the page says "Mix for Default"
    When I pick the game "Blocks"
    And I delete ShowSteward Mix from "Gameplay" in OBS
    Then the page says "2 scenes don't have ShowSteward Mix"
    And I can press "Put it in them"
    And the page says "Mix for Blocks"

  @screen @mac @mixer/page-on-a-mac
  Scenario: The Mixer page on a Mac
    Given I use ShowSteward on a Mac
    And "Alert sounds" is set to "80"
    And "Effect sounds" is set to "20"
    When I open the Mixer page
    Then the page says:
      | words                                |
      | The mixer can't run on this computer |
      | The mixer is for Windows for now.    |
    And the sliders are at:
      | sound   | volume |
      | Alerts  | 80     |
      | Effects | 20     |
