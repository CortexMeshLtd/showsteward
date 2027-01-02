Feature: An assistant asks before viewers hear a silent microphone

  Background:
    Given my assistant is connected, and may:
      | permission         |
      | Set up             |
      | Build in OBS       |
      | Control the stream |
      | Moderate           |
    And OBS has the scenes:
      | scene         | sources      | on air |
      | Gaming        | Desk mic     |        |
      | Just Chatting | Desk mic     |        |
      | BRB           | Spare mic    | Yes    |
      | Webcam        | Elgato, Talk |        |
    And these sources are in OBS:
      | source    | is                             |
      | Desk mic  | a microphone                   |
      | Spare mic | a microphone, muted            |
      | Elgato    | a webcam                       |
      | Talk      | a group with Desk mic, hidden  |

  @core @73/silent-microphone-asks
  Scenario: I am asked before a scene lets viewers hear my microphone, and only then
    When my assistant asks to 'Switch OBS to the scene "Gaming"'
    Then I am asked:
      | question                         | why                                                               |
      | Switch OBS to the scene "Gaming" | Viewers will hear the microphone "Desk mic", which is silent now. |
    And the scene on air is "BRB"
    When I answer "Not now"
    Then the scene on air is "BRB"
    When my assistant asks to 'Switch OBS to the scene "Gaming"'
    And I answer "Allow"
    Then the scene on air is "Gaming"
    When my assistant asks to 'Switch OBS to the scene "Just Chatting"'
    Then the scene on air is "Just Chatting"
    And I am not asked anything
    When my assistant asks to 'Switch OBS to the scene "BRB"'
    Then the scene on air is "BRB"
    And I am not asked anything

  @core @assistants/other-ways-to-be-heard
  Scenario Outline: Every way to let viewers hear one asks, even with "Ask me first" off: <request>
    Given "Ask me first" is off
    When my assistant asks to '<request>'
    Then I am asked:
      | why   |
      | <why> |
    And nothing changes in OBS
    When I answer "Not now"
    Then nothing changes in OBS
    And my assistant is told:
      | words                                                         |
      | The streamer chose "Not now" on their PC, so it was not done. |

    Examples:
      | request                                                 | why                                                                                                                                                                           |
      | Switch OBS to the scene "Gaming"                        | Viewers will hear the microphone "Desk mic", which is silent now.                                                                                                             |
      | Switch OBS to the scene "Webcam"                        | Viewers will hear "Elgato", which is silent now, and it may be a microphone or a capture card. If it has no microphone, mute it in OBS and you won't be asked about it again. |
      | Put "Desk mic" in "BRB"                                 | Viewers will hear the microphone "Desk mic" in the scene "BRB", where it is silent now.                                                                                       |
      | Show "Talk" in "Webcam"                                 | Viewers will hear the microphone "Desk mic" in the scene "Webcam", where it is silent now.                                                                                    |
      | Run a command that switches OBS to "Gaming"             | viewers will hear the microphone "Desk mic", which is silent now                                                                                                              |
      | Start the part of my show that switches OBS to "Gaming" | viewers will hear the microphone "Desk mic", which is silent now                                                                                                              |
      | Save a rule that switches OBS to "Gaming"               | viewers will hear the microphone "Desk mic", which is silent in other scenes                                                                                                  |
      | Set off a panic button that switches OBS to "Gaming"    | Viewers will hear the microphone "Desk mic", which is silent now.                                                                                                             |

  @core @assistants/unmuting-mic-asks
  Scenario: Unmuting a microphone in OBS always asks
    Given "Ask me first" is off
    When my assistant asks to 'Unmute "Spare mic" in OBS'
    Then I am asked:
      | question                  | why                                           |
      | Unmute "Spare mic" in OBS | Viewers will hear the microphone "Spare mic". |
    And the source "Spare mic" is muted in OBS
    When I answer "Allow"
    Then the source "Spare mic" isn't muted in OBS

  @core @assistants/mic-viewers-cant-hear
  Scenario Outline: No question for a microphone that stays silent: <what>, <is>
    Given the source "Desk mic" in OBS has:
      | what   | is   |
      | <what> | <is> |
    When my assistant asks to 'Switch OBS to the scene "Gaming"'
    Then the scene on air is "Gaming"
    And I am not asked anything

    Examples:
      | what             | is                          |
      | Muted            | Yes                         |
      | Volume           | 0                           |
      | Audio monitoring | Monitor only, not on stream |
      | Audio tracks     | None                        |

  @core @assistants/game-mix-with-mic
  Scenario: A game whose mix lets viewers hear my microphone asks too
    Given "Ask me first" is off
    And the mixer has "Microphone", which viewers hear in these scenes:
      | game      | scene | heard |
      | None      | BRB   | No    |
      | Minecraft | BRB   | Yes   |
    When my assistant asks to 'Put the game layout "Minecraft" on stream'
    Then I am asked:
      | why                                                     |
      | Viewers will hear your microphone, which is silent now. |
    And viewers can't hear "Microphone"
    When I answer "Allow"
    Then viewers can hear "Microphone"

  @core @assistants/obs-changed-while-asked
  Scenario: Nothing is done if OBS changed while I was being asked
    When my assistant asks to 'Switch OBS to the scene "Gaming"'
    Then I am asked:
      | question                         | why                                                               |
      | Switch OBS to the scene "Gaming" | Viewers will hear the microphone "Desk mic", which is silent now. |
    When I add the microphone "Second mic" to the scene "Gaming" in OBS
    And I answer "Allow"
    Then the scene on air is "BRB"
    And my assistant is told:
      | words                                          |
      | OBS changed while the streamer was being asked |

  @core @assistants/cant-tell-asks
  Scenario Outline: I am asked when OBS doesn't say <what>
    Given OBS doesn't say '<what>'
    When my assistant asks to 'Switch OBS to the scene "Gaming"'
    Then I am asked:
      | why   |
      | <why> |
    And the scene on air is "BRB"

    Examples:
      | what                          | why                                                                                                  |
      | what is in the scene "Gaming" | ShowSteward can't tell whether viewers would hear a microphone: OBS didn't answer.                   |
      | whether "Desk mic" is muted   | Viewers may hear the microphone "Desk mic", which is silent now: OBS didn't say whether it is muted. |

  @core @assistants/my-own-switch-never-asks
  Scenario Outline: What I do myself is never questioned: my <way>
    When I switch to the scene "Gaming" with my "<way>"
    Then the scene on air is "Gaming"
    And I am not asked anything

    Examples:
      | way         |
      | hotkey      |
      | deck button |
      | rule        |
