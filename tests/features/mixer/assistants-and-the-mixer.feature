Feature: An AI assistant and the mixer

  Background:
    Given my assistant is connected, and may:
      | permission         |
      | Control the stream |
      | Set up             |
    And "Ask me first" is off

  @core @90/assistant-changes-it
  Scenario: An assistant turns the game down and mutes me, and I undo it
    Given the mixer is on
    And "Game" is at 90 in the mixer
    When my assistant asks to "Turn the Game down to 40"
    Then "Game" is at 40 in the mixer
    And I am not asked anything
    And the AI assistants page lists:
      | line                        | note              |
      | Changed "Game" in the mixer | Volume 40, was 90 |
    When I undo 'Changed "Game" in the mixer'
    Then "Game" is at 90 in the mixer
    When my assistant asks to "Mute the Microphone"
    Then viewers can't hear "Microphone"
    And I am not asked anything

  @core @mixer/assistant-asks-first
  Scenario Outline: An assistant asks before viewers hear something else, even with "Ask me first" off
    Given the mixer is on
    And the mixer stands in for these in OBS:
      | source        |
      | Mic/Aux       |
      | Desktop Audio |
    When my assistant asks to "<do what>"
    Then I am asked:
      | question   | why                       |
      | <question> | <what viewers would hear> |
    When I answer "Not now"
    Then the mixer is as I left it
    And nothing changes in OBS

    Examples:
      | do what                            | question                                                        | what viewers would hear                                                                                   |
      | Make Hollow Knight one of my games | Use "Hollow Knight" (hollow_knight.exe) for "Game" in the mixer | Viewers would hear the sound from "Hollow Knight" (hollow_knight.exe) whenever the mixer is on.           |
      | Add Google Chrome                  | Add "Google Chrome" (chrome.exe) to the mixer                   | Viewers would hear the sound from "Google Chrome" (chrome.exe) whenever the mixer is on.                  |
      | Switch the mixer off               | Switch the mixer off                                            | Viewers would no longer hear the mixer's sound. It unmutes these OBS sources: "Mic/Aux", "Desktop Audio". |

  @core @mixer/assistant-allowed
  Scenario: What I allow is done
    Given the mixer is on
    When my assistant asks to "Add Google Chrome"
    And I answer "Allow"
    Then "Google Chrome" is in the mixer

  @core @mixer/assistant-asks-to-switch-on
  Scenario: An assistant asks before it switches the mixer on
    Given the mixer is off
    And OBS has the scenes:
      | scene    | sources                |
      | Gameplay | Mic/Aux, Desktop Audio |
    When my assistant asks to "Switch the mixer on"
    Then I am asked:
      | question            | why                                                                                                       |
      | Switch the mixer on | Viewers would hear the mixer's sound from now on. It mutes these OBS sources: "Mic/Aux", "Desktop Audio". |
    When I answer "Not now"
    Then the mixer is off
    And nothing changes in OBS

  @core @mixer/assistant-asks-to-be-heard
  Scenario Outline: An assistant never puts my microphone on air by itself
    Given the mixer is on
    And the scene on air is "BRB"
    And "Microphone" is <how it is> in the mixer
    When my assistant asks to "<do what>"
    Then I am asked 'Let viewers hear "Microphone"'
    When I answer "Not now"
    Then viewers can't hear "Microphone"

    Examples:
      | how it is       | do what                                  |
      | muted           | Unmute the Microphone                    |
      | at 0            | Turn the Microphone up to 70             |
      | silent in "BRB" | Let the Microphone be heard in the scene |

  @core @mixer/assistant-cant-record-me
  Scenario: An assistant can never record my microphone
    Given the mixer is on
    When my assistant asks to "Record 5 seconds of the Microphone"
    Then nothing is recorded
    And my assistant is told "The arguments are not right: arguments: action"

  @core @mixer/assistant-undo-other-game
  Scenario: Undo waits until the same game is picked
    Given the mixer is on
    And I have the game "Blocks"
    And "Game" is at 90 in the mixer
    When I pick the game "Blocks"
    And my assistant asks to "Turn the Game down to 40"
    And I pick the game "Default"
    And I undo 'Changed "Game" in the mixer'
    Then "Game" is at 90 in the mixer
    And I am told "Another game is picked now, and that change was for the game before. Pick that one again, then undo."
    When I pick the game "Blocks"
    Then "Game" is at 40 in the mixer
