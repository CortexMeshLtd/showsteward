Feature: What the running order asks

  Background:
    Given my show "Friday" has the parts:
      | part          | scene         |
      | Starting soon | Starting soon |
      | Chat          | Chat          |

  Rule: Where a question shows

    @journey @52/the-questions @show/answer-in-one-window
    Scenario: A question reaches me whichever windows are open, and one answer is enough
      Given the source "Mic/Aux" is muted in OBS
      And no window is open
      When I press the hotkey "Start or end the show"
      Then the dashboard opens
      And "Not quite ready" opens over the dashboard
      When I open the Studio
      Then "Not quite ready" opens over the Studio
      When I answer "Start anyway"
      And 2 seconds pass
      And I press the hotkey "Start or end the show"
      Then "End the show now?" opens over the dashboard
      And "End the show now?" opens over the Studio
      When I answer "Keep going" in the Studio
      Then "End the show now?" closes in the dashboard
      And "End the show now?" closes in the Studio
      And the show is in the part "Starting soon"

    @screen @show/question-over-any-page
    Scenario Outline: A question opens over whatever a window shows
      Given <what the window shows>
      When the show asks "Not quite ready"
      Then "Not quite ready" opens over <what>

      Examples:
        | what the window shows                         | what              |
        | the Running order panel isn't on my dashboard | the dashboard     |
        | the compact strip is open                     | the compact strip |
        | setup is open                                 | setup             |
        | I am on the Alerts page                       | the Studio        |

  Rule: Answering it

    @screen @show/safe-answer-has-the-keyboard @show/escape-means-no
    Scenario Outline: Enter picks the safe answer in every question, and Escape means no
      Given the show asks "<question>"
      When I press the key "<key>"
      Then ShowSteward is told I answered "<answer>"
      And "<question>" closes

      Examples:
        | question                | key    | answer     |
        | Not quite ready         | Enter  | Not now    |
        | Go live on Twitch now?  | Enter  | Not now    |
        | End the stream as well? | Enter  | Keep going |
        | End the show now?       | Enter  | Keep going |
        | End the show now?       | Escape | Keep going |

    @screen @show/double-click-answers-one-question
    Scenario: Double-clicking Start anyway doesn't press Go live
      Given the show asks "Not quite ready"
      And "Start show also goes live in OBS" is on
      When I double-click "Start anyway"
      Then I am asked "Go live on Twitch now?"
      And I am not live

    @screen @show/answer-that-got-lost
    Scenario: An answer that got lost asks me again
      Given the show asks "End the show now?"
      And my next answer gets lost on its way to ShowSteward
      When I answer "End show"
      Then I am told "Your answer didn't get through"
      And I am asked "End the show now?"
      When I answer "End show"
      Then "End the show now?" closes
      And no show is running

  Rule: Not quite ready

    @core @show/not-ready-asks-first
    Scenario: When the check finds something, I choose whether to start
      Given the source "Mic/Aux" is muted in OBS
      When I press "Start show"
      Then I am asked "Not quite ready"
      When I answer "Not now"
      Then no show is running
      When I press "Start show"
      And I answer "Start anyway"
      Then the show is in the part "Starting soon"

    @screen @show/question-turns-ready @show/unmute-in-not-quite-ready
    Scenario: I can put things right in the question itself, and it turns into You are ready
      Given my overlay is open in OBS
      And the source "Mic/Aux" is muted in OBS
      And I am on the dashboard
      When I press "Start show"
      Then I am asked "Not quite ready"
      And the page says "Your microphone is muted in OBS"
      When I press "Unmute"
      And my microphone picks up "my voice"
      And 5 seconds pass
      Then the page says:
        | words                  |
        | You are ready          |
        | Everything is fine now |
      And I can press "Start show"
      And the keyboard is still in the question

    @core @show/check-that-never-answers @show/question-goes-with-its-show
    Scenario: A check that Twitch never answers asks me all the same, and the question goes with its show
      Given Twitch doesn't answer
      When I press "Start show"
      Then I am asked "Not quite ready"
      And I can press "Start anyway"
      When I delete the show "Friday"
      Then "Not quite ready" closes
      And no show is running
