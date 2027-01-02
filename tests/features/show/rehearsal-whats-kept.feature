Feature: After a rehearsal, what was pretend is gone

  Rule: What stays and what goes

    @core @62/summary-and-whats-kept @show/what-i-did-myself-is-kept
    Scenario: What the pretend audience did is gone from everything, and what was real is kept
      Given my donation goal is at £40
      And I have the widget "Latest follower"
      And I have the command "!hug", which has been used 12 times
      And the counter "Deaths" is at 7
      And I started a rehearsal
      When I press "Donation" in the Rehearsal bar
      And a pretend viewer says "!hug" in chat
      And I press "Follow" in the Rehearsal bar
      And I add 1 to the counter "Deaths"
      Then the counter "Deaths" is at 8
      When Kettle_Kat follows me
      And I press "Follow" in the Rehearsal bar
      And I end the rehearsal
      Then these say:
        | what               | says       |
        | My donation goal   | £40        |
        | !hug has been used | 12 times   |
        | Deaths             | 8          |
        | Latest follower    | Kettle_Kat |
      And no pretend person is in the top lists
      And no pretend person is in my event list

    @core @62/held-alert-left-out @show/real-alert-waiting-still-plays
    Scenario Outline: Pretend alerts that were still waiting never play, and real ones do
      Given I started a rehearsal
      And alerts are held
      And <how many> of the pretend audience's alerts are waiting
      When Kettle_Kat follows me
      And I end the rehearsal
      And I let alerts play again
      Then Kettle_Kat's follow alert plays
      And no pretend alert plays
      And Activity says "The rehearsal ended. What it changed has gone. <words>"

      Examples:
        | how many | words                                                                       |
        | 1        | 1 alert still waiting from it was left from the rehearsal and won't play.   |
        | 2        | 2 alerts still waiting from it were left from the rehearsal and won't play. |

  Rule: That was the rehearsal

    @core @show/summary-of-a-good-rehearsal @show/part-only-just-over
    Scenario: A rehearsal where everything worked
      Given everything the pre-show check looks at is fine
      And my show "Friday" has the parts:
        | part          | scene         | planned    |
        | Starting soon | Starting soon |            |
        | Chat          | Chat          | 5 minutes  |
        | Ending        | Ending        |            |
      When I rehearse it, with 5 minutes and 50 seconds of "Chat" and 8 minutes in all
      And 2 alerts play
      And I end the rehearsal
      Then the rehearsal's summary says:
        | line                 |
        | 8 minutes, 3 parts.  |
        | 2 alerts played      |
        | Every scene changed  |
      And the rehearsal's summary doesn't say "Chat ran"

    @core @show/summary-says-what-needs-a-look @show/summary-counts-problems
    Scenario: The summary says what needs a look
      Given everything the pre-show check looks at is fine
      And my show "Friday" has the parts:
        | part          | scene         | says   | planned    |
        | Starting soon | Starting soon |        |            |
        | Chat          | Gone          | Hello! | 2 minutes  |
      And the scene "Gone" is deleted in OBS
      When I start a rehearsal
      And I answer "Start anyway"
      And I press "Stop" in the Rehearsal bar
      And I press "Next"
      And 4 minutes pass
      And I end the rehearsal
      Then the rehearsal's summary says:
        | line                          | more                                                                                                      |
        | No alerts played              | Check that your alerts are on, and that the overlay is in OBS.                                            |
        | The scene didn't change.      | OBS has no scene called "Gone"; it may have been renamed or removed. Choose the scene again in this part. |
        | Chat ran 2 minutes over       | You planned 2 minutes                                                                                     |
        | 1 thing only listed, not sent | They are in Activity.                                                                                     |

    @core @show/parts-not-tried
    Scenario: The summary names the parts I didn't try
      Given everything the pre-show check looks at is fine
      And my show "Friday" has the parts:
        | part          |
        | Starting soon |
        | Chat          |
        | Gameplay      |
        | Ending        |
      When I start a rehearsal
      And I press "Next"
      And I end the rehearsal
      Then the rehearsal's summary says:
        | line                                 | more                        |
        | 2 of 4 parts tried, with no problems | Not tried: Gameplay, Ending |

    @screen @show/change-a-part-from-the-summary @show/summary-says-pretend-is-gone
    Scenario: I read the summary, and change a part from it
      Given everything the pre-show check looks at is fine
      And I rehearsed the show "Friday", and "Chat" ran 2 minutes over
      When I end the rehearsal
      Then "That was the rehearsal" says "Chat ran 2 minutes over"
      And "That was the rehearsal" says "What the pretend audience did is gone from your counts, goals and latest follower."
      When I press "Change it"
      Then the Studio is open at "Running order, Friday, Chat"
