Feature: The shoutout and the hello of a raid welcome

  Background:
    Given it is "20:50"
    And I am live
    And OtherStreamer raided me with 42 viewers

  Rule: Twitch lets one shoutout go every 2 minutes

    @core @57/shoutout-waits-turn @show/two-raids-close-together
    Scenario: Shoutouts wait their turn and go by themselves, and nobody's hello waits for them
      Given I shouted out ModMina on Twitch 30 seconds ago
      When I welcome OtherStreamer
      Then ShowSteward has said hello to OtherStreamer 1 time
      And ShowSteward has shouted out OtherStreamer 0 times
      When Rookwood raids me with 10 viewers
      And I welcome Rookwood
      Then ShowSteward has said hello to Rookwood 1 time
      When 90 seconds pass
      Then ShowSteward has shouted out OtherStreamer 1 time
      And ShowSteward has shouted out Rookwood 0 times
      When 2 minutes pass
      Then ShowSteward has shouted out Rookwood 1 time

    @screen @show/shoutout-counts-down @show/earlier-shoutout-in-the-panel
    Scenario: The panel counts down to a shoutout that waits, also under the next welcome
      Given I shouted out ModMina on Twitch 1 second ago
      And I welcomed OtherStreamer
      When I open the dashboard
      Then "Welcoming OtherStreamer" says "The shoutout goes out in 1:59"
      And "Welcoming OtherStreamer" says "Twitch allows one every 2 minutes"
      And I can press "Cancel"
      When 72 seconds pass
      Then "Welcoming OtherStreamer" says "The shoutout goes out in 0:47"
      When Rookwood raids me with 10 viewers
      And I welcome Rookwood
      Then "Welcoming Rookwood" says "OtherStreamer's shoutout goes out in 0:47"
      And I can press "Cancel OtherStreamer's shoutout"

    @core @show/cancel-a-waiting-shoutout
    Scenario: Cancel stops a waiting shoutout, and nothing else
      Given in my chat, "Followers-only" is on
      And I shouted out ModMina on Twitch 30 seconds ago
      When I welcome OtherStreamer
      And I press "Cancel"
      And 2 minutes pass
      Then ShowSteward has shouted out OtherStreamer 0 times
      And in my chat, "Followers-only" is off

    @core @show/same-channel-within-the-hour @show/shoutout-only-while-live
    Scenario Outline: When Twitch won't allow the shoutout, it says why, and the hello is still said
      Given <what happened>
      When I welcome OtherStreamer
      Then the welcome says:
        | line            | why   |
        | Not shouted out | <why> |
      And ShowSteward has said hello to OtherStreamer 1 time

      Examples:
        | what happened                                        | why                                                                                           |
        | I shouted out OtherStreamer on Twitch 20 minutes ago | Twitch allows the same channel one shoutout an hour. OtherStreamer can have another at 21:30. |
        | my stream ended                                      | Twitch only allows shoutouts while you are live.                                              |

    @core @show/why-a-waiting-shoutout-never-goes
    Scenario Outline: A waiting shoutout is dropped when it no longer makes sense
      Given I shouted out ModMina on Twitch 30 seconds ago
      When I welcome OtherStreamer
      And <what happens>
      Then the welcome says:
        | line            | why   |
        | Not shouted out | <why> |
      When 2 minutes pass
      Then ShowSteward has shouted out OtherStreamer 0 times

      Examples:
        | what happens                     | why                                |
        | I ban OtherStreamer              | They were banned.                  |
        | I set off panic                  | The panic button was pressed.      |
        | I sign in to Twitch as "ModMina" | You switched Twitch account since. |

  Rule: What goes wrong

    @core @57/hello-fails-try-again @show/try-the-hello-again @show/no-second-try-during-panic
    Scenario Outline: A hello that didn't work says so, the rest is done, and Try again says it once, after any panic
      Given Twitch "<does>" the next chat message
      When I welcome OtherStreamer
      Then the welcome says:
        | line   | button    |
        | <line> | Try again |
      And ShowSteward has shouted out OtherStreamer 1 time
      When I set off panic
      And I press "Try again"
      Then I am told "The panic button is on. Try again after Undo."
      And ShowSteward has said hello to OtherStreamer 0 times
      When I undo panic
      And I press "Try again"
      Then ShowSteward has said hello to OtherStreamer 1 time
      And ShowSteward has shouted out OtherStreamer 1 time

      Examples:
        | does           | line                           |
        | refuses        | The message wasn't sent        |
        | doesn't answer | The message may not be in chat |

    @core @show/one-welcome-at-a-time
    Scenario: A second raid waits while the first welcome is still at work
      Given I welcomed OtherStreamer, and Twitch hasn't answered yet
      When Rookwood raids me with 10 viewers
      And I welcome Rookwood
      Then I am told "Wait until OtherStreamer's welcome has finished."
      And Rookwood's raid can be welcomed

    @core @show/welcome-panel-goes-by-itself
    Scenario: A finished welcome goes by itself after 2 minutes, unless something still needs me
      When I welcome OtherStreamer
      And 2 minutes pass
      Then no welcome is shown
      When Rookwood raids me with 10 viewers
      And Twitch "refuses" the next chat message
      And I welcome Rookwood
      And 2 minutes pass
      Then the welcome says:
        | line                    | button    |
        | The message wasn't sent | Try again |
      When I press "Close"
      Then no welcome is shown
