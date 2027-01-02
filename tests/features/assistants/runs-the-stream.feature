Feature: An assistant runs my stream when I ask it to

  Background:
    Given my assistant is connected, and may:
      | permission         |
      | Set up             |
      | Control the stream |
      | Moderate           |
    And "Ask me first" is on
    And I am live

  @core @73/switch-scene-and-undo
  Scenario: My assistant switches scene, and Undo only goes back if I haven't moved on
    Given OBS is connected
    And the scene on air is "Gaming"
    When my assistant asks to 'Switch OBS to the scene "BRB"'
    Then the scene on air is "BRB"
    And the AI assistants page lists:
      | line                  | buttons |
      | Switched OBS to "BRB" | Undo    |
    When I undo 'Switched OBS to "BRB"'
    Then the scene on air is "Gaming"
    And I am told 'Switched back to "Gaming".'
    When my assistant asks to 'Switch OBS to the scene "BRB"'
    And I switch to the scene "Just Chatting"
    And I undo 'Switched OBS to "BRB"'
    Then the scene on air is "Just Chatting"
    And I am told:
      | words                                                    |
      | OBS isn't on "BRB" any more, so it was left where it is. |
    When OBS closes
    And my assistant asks to 'Switch OBS to the scene "BRB"'
    Then my assistant is told:
      | words                      |
      | OBS is not open. Open OBS. |
    And I am not asked anything

  @core @73/mic-undo-after-restart
  Scenario: My assistant mutes my microphone, and Undo works after a restart
    Given OBS is connected
    And the source "Mic/Aux" isn't muted in OBS
    When my assistant asks to 'Mute "Mic/Aux" in OBS'
    Then the source "Mic/Aux" is muted in OBS
    And I am not asked anything
    When ShowSteward restarts
    And I undo 'Muted "Mic/Aux" in OBS'
    Then the source "Mic/Aux" isn't muted in OBS
    And I am told '"Mic/Aux" is unmuted again.'
    When my assistant asks to 'Mute "Mic/Aux" in OBS'
    And the source "Mic/Aux" isn't muted in OBS
    And I undo 'Muted "Mic/Aux" in OBS'
    Then the source "Mic/Aux" isn't muted in OBS
    And I am told '"Mic/Aux" has been unmuted since then, so it was left as it is.'

  @core @73/counter-made-and-counted
  Scenario: My assistant makes a counter and adds to it, and Undo never loses a count of mine
    Given I have no counters
    When my assistant asks to "Save a counter", with:
      | what | is     |
      | Name | Deaths |
    And my assistant asks to 'Add 1 to the counter "Deaths"'
    Then the counter "Deaths" is at 1
    And the AI assistants page lists:
      | line                       | buttons       |
      | Deaths: 1                  | Undo          |
      | Added the counter "Deaths" | Open and Undo |
    When ShowSteward restarts
    And I undo "Deaths: 1"
    Then the counter "Deaths" is at 0
    When my assistant asks to 'Add 1 to the counter "Deaths"'
    And I change the counter "Deaths" to have:
      | what  | is |
      | Count | 2  |
    And I undo "Deaths: 1"
    Then the counter "Deaths" is at 2
    And I am told 'The counter "Deaths" has changed since then, so undoing this would lose that change.'

  @core @73/panic-asks-first
  Scenario: The panic button goes off only when I allow it
    Given OBS is connected
    When my assistant asks to "Set off the panic button"
    Then I am asked:
      | question                 | why                                           |
      | Set off the panic button | The panic button changes your stream at once. |
    When I answer "Not now"
    Then panic is off
    And nothing changes in OBS
    And my assistant is told:
      | words                                                         |
      | The streamer chose "Not now" on their PC, so it was not done. |
    And the AI assistants page lists:
      | line                              | note                |
      | Asked to set off the panic button | You chose “Not now” |
    When my assistant asks to "Set off the panic button"
    And 50 seconds pass
    Then panic is off
    And my assistant is told:
      | words                                                                |
      | The streamer did not answer on their PC in time, so it was not done. |
    And the AI assistants page lists:
      | line                              | note                                        |
      | Asked to set off the panic button | Nobody answered in time, so it was not done |
    And I am not asked anything
    When my assistant asks to "Set off the panic button"
    And I answer "Allow"
    Then panic is on
    And the AI assistants page lists:
      | line        | note           |
      | Panic is on | You allowed it |

  @core @assistants/costly-actions-ask
  Scenario Outline: My assistant asks before it can <request>, and doesn't when I say no
    Given OBS is connected
    When my assistant asks to '<request>'
    Then I am asked:
      | question  | why   |
      | <request> | <why> |
    And nothing is sent to Twitch
    And nothing changes in OBS
    When I answer "Not now"
    Then my assistant is told:
      | words                                                         |
      | The streamer chose "Not now" on their PC, so it was not done. |
    And nothing is sent to Twitch
    And nothing changes in OBS

    Examples:
      | request                            | why                                               |
      | Run a 90-second ad                 | Viewers see an ad straight away.                  |
      | Start the prediction "Will I win?" | Viewers bet their channel points on it.           |
      | Start or stop recording            | It starts or stops your recording.                |

  @core @assistants/show-starts-when-allowed
  Scenario: My show starts only when I allow it
    Given my show "Friday" has the parts:
      | part          |
      | Starting soon |
      | The game      |
    When my assistant asks to "Start or end the show"
    Then I am asked:
      | question              | why                          |
      | Start or end the show | It starts or ends your show. |
    And nothing changes in OBS
    And no show is running
    When I answer "Not now"
    Then no show is running
    And I am not asked anything
    When my assistant asks to "Start or end the show"
    And I answer "Allow"
    Then I am asked "Not quite ready"
    When I answer "Start anyway"
    Then the show is in the part "Starting soon"

  @core @assistants/winner-when-allowed
  Scenario: Nobody wins, and no winner is passed over, until I allow it
    Given the giveaway "Hollow Knight key" is open
    And Kettle_Kat is in the giveaway
    When my assistant asks to "Draw a winner"
    Then I am asked:
      | question      | why                             |
      | Draw a winner | It draws who wins the giveaway. |
    And nobody is being drawn
    When I answer "Not now"
    Then nobody is drawn
    When my assistant asks to "Draw a winner"
    And I answer "Allow"
    And the draw lands on Kettle_Kat
    And my assistant asks to "Draw again"
    Then I am asked:
      | question   | why                                               |
      | Draw again | It passes over the winner and draws someone else. |
    And nobody is being drawn
    When I answer "Not now"
    Then Kettle_Kat is drawn

  @core @assistants/pick-when-allowed
  Scenario: Nobody in chat is picked until I allow it
    Given Kettle_Kat says "hello" in chat
    When my assistant asks to "Pick someone in chat now"
    Then I am asked:
      | question                 | why                              |
      | Pick someone in chat now | It picks someone in chat to win. |
    And nobody is being drawn
    When I answer "Not now"
    Then nobody is drawn
    When my assistant asks to "Pick someone in chat now"
    And I answer "Allow"
    And the draw lands on Kettle_Kat
    Then Kettle_Kat is drawn

  @core @assistants/ad-without-asking
  Scenario: With "Ask me first" off, an ad runs without a question
    When I turn off "Ask me first"
    And my assistant asks to "Run a 60-second ad"
    Then Twitch is sent:
      | what | is         |
      | Ad   | 60 seconds |
    And I am not asked anything
    And the AI assistants page lists:
      | line               |
      | Ran a 60-second ad |

  @core @assistants/poll-without-asking
  Scenario: My assistant starts a poll without a question
    When my assistant asks to 'Start the poll "Which boss next?"'
    Then the poll "Which boss next?" is "running" on my dashboard
    And I am not asked anything
    And the AI assistants page lists:
      | line                   |
      | Poll started on Twitch |

  @core @assistants/too-many-questions
  Scenario: An assistant can't bury me in questions
    Given 10 questions from my assistant are waiting
    When my assistant asks to "Set off the panic button"
    Then 10 questions from my assistant are waiting
    And my assistant is told:
      | words                                                          |
      | ShowSteward is already asking the streamer about other things. |

  @screen @assistants/question-waits-for-me
  Scenario: The question can't be allowed by accident
    Given I am asked:
      | question                 | why                                           |
      | Set off the panic button | The panic button changes your stream at once. |
    When I open the dashboard
    Then the page says:
      | words                                                                     |
      | My assistant asks to                                                      |
      | Nothing happens unless you allow it.                                      |
      | It waits 50 more seconds for your answer. With no answer, it is not done. |
    And the keyboard is on "Not now"
    When 10 seconds pass
    Then the page says "It waits 40 more seconds for your answer. With no answer, it is not done."
