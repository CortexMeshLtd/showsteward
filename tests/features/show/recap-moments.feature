Feature: The moments in a recap, and watching them again

  Rule: Chat going wild

    @core @59/chat-going-wild @show/one-marker-in-five-minutes @show/wild-again-later @show/wild-chat-leaves-out-commands
    Scenario: Many people saying the same thing is one moment, with a marker, and never quotes a command
      Given I have been live for 20 minutes, with 1 person chatting each minute
      When 7 people say "THE CHICKEN" in chat within a minute
      Then Twitch has 1 marker from me
      When 3 minutes pass
      And 7 people say "AGAIN" in chat within a minute
      Then Twitch has 1 marker from me
      When 3 minutes pass
      And 8 people say "!join" in chat within a minute, and 4 of them "LET'S GO" too
      Then Twitch has 2 markers from me
      When my stream ends
      Then the recap has the moments:
        | time    | moment         | words       |
        | 0:20:00 | Chat went wild | THE CHICKEN |
        | 0:26:00 | Chat went wild | LET'S GO    |

    @core @show/when-chat-is-wild
    Scenario Outline: What counts as wild
      Given I have been live for <time>, with <usual> chatting each minute
      When <now> people say "THE CHICKEN" in chat within a minute
      Then Twitch has <markers> from me

      Examples:
        | time       | usual    | now | markers   |
        | 20 minutes | 1 person | 3   | 0 markers |
        | 20 minutes | 1 person | 4   | 1 marker  |
        | 20 minutes | 5 people | 10  | 0 markers |
        | 20 minutes | 5 people | 15  | 1 marker  |
        | 3 minutes  | 1 person | 15  | 0 markers |

    @core @59/one-person-spamming @show/bots-are-not-a-crowd @show/restart-is-not-a-wild-chat
    Scenario: One person spamming, chat bots, or a chat that was busy before I opened ShowSteward isn't chat going wild
      Given I have been live for 20 minutes, with 1 person chatting each minute
      When Kettle_Kat says "THE CHICKEN" in chat 30 times within a minute
      Then Twitch has 0 markers from me
      When 6 chat bots post within a minute
      Then Twitch has 0 markers from me
      When I close ShowSteward
      And 15 people chat each minute
      And I start ShowSteward
      And 10 minutes pass
      And my stream ends
      Then the recap has no moments
      And Twitch has 0 markers from me

  Rule: Other moments

    @core @59/dashboard-marker @59/raid-is-a-moment @show/no-marker-for-wild-chat @show/recap-settings-stay
    Scenario: My own markers and the raids are moments, and a wild chat still is with its marker switched off
      Given I have been live for 20 minutes
      And "Put a marker when chat goes wild" is off
      When ShowSteward restarts
      And 6 minutes pass
      And 7 people say "THE CHICKEN" in chat within a minute
      Then Twitch has 0 markers from me
      When I put a marker with the note "chicken falls in", 0:42:10 into my stream
      And OtherStreamer raids me with 42 viewers
      And I welcome OtherStreamer
      And Rookwood raids me with 10 viewers
      And my stream ends
      Then the recap has the moments:
        | moment                               | words             |
        | Chat went wild                       | THE CHICKEN       |
        | Marker added, at 0:42:10             | chicken falls in  |
        | OtherStreamer raided with 42 viewers | You welcomed them |
        | Rookwood raided with 10 viewers      |                   |
      And the recap's list to thank is:
        | who           |
        | OtherStreamer |
        | Rookwood      |

  Rule: Watching one again

    @core @59/watch-on-twitch @show/twitch-away-is-not-deleted @show/past-stream-deleted
    Scenario: Watch on Twitch opens 10 seconds before the moment, for as long as Twitch has the past stream
      Given I have a recap with a moment at 0:42:10
      And Twitch can't be reached
      When I press "Watch on Twitch" on the moment
      Then I am told "Twitch could not be asked. Try again in a moment."
      When Twitch answers again
      And I press "Watch on Twitch" on the moment
      Then my browser opens my past stream at 0:42:00
      When Twitch deletes my past stream
      And I press "Watch on Twitch" on the moment
      Then I am told "Twitch has deleted this past stream."
      And the moment can't be watched any more

    @core @show/one-of-two-past-streams-deleted
    Scenario: A stream that dropped has two past streams, and one can still be watched
      Given my stream dropped and came back, with a moment before the drop and one after it
      And Twitch has deleted the first of the two past streams
      When I press "Watch on Twitch" on the moment before the drop
      Then I am told "Twitch has deleted this past stream."
      And the moment before the drop can't be watched any more
      When I press "Watch on Twitch" on the moment after the drop
      Then my browser opens the second past stream

    @core @59/past-streams-off
    Scenario: With past streams switched off on Twitch, the moment has its time alone
      Given past streams are switched off on Twitch
      And I have been live for 20 minutes, with 1 person chatting each minute
      When 7 people say "THE CHICKEN" in chat within a minute
      And my stream ends
      Then the recap has the moments:
        | time    | moment         | words       |
        | 0:20:00 | Chat went wild | THE CHICKEN |
      And the moment can't be watched, as Twitch has no past stream

    @screen @show/what-moments-say-without-a-past-stream @59/quiet-stream
    Scenario Outline: Moments says why there is nothing to watch
      Given I have a recap with <moments>
      When I open the Recaps page
      Then the page says "<words>"
      And the page has no "Watch on Twitch"

      Examples:
        | moments                                        | words                                                                                                                         |
        | no moments                                     | No busy moments this time                                                                                                     |
        | no moments                                     | Chat kept a steady pace. Markers you press yourself show here too.                                                            |
        | two moments Twitch never made a past stream of | Twitch has no past stream for this, so there is nothing to watch: past streams may be switched off. Here are the times alone. |
        | two moments whose past stream was deleted      | Twitch has deleted this past stream, so here are the times alone.                                                             |
