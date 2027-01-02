Feature: A recap of each stream

  Rule: What it counts

    @core @show/recap-counts-the-stream @show/recap-leaves-out-tests @show/private-donor-has-no-name @show/order-of-who-to-thank
    Scenario: The recap has the numbers of the stream and who to thank, without tests or private names
      Given I am live
      When 100 people watch the first half of my stream, and 128 the second
      And this happens on my stream:
        | who           | what                            |
        | 13 viewers    | follow                          |
        | Kettle_Kat    | follows                         |
        | Rookwood      | cheers 800 bits                 |
        | OtherStreamer | raids with 42 viewers           |
        | VipVera       | gives £20.00 on Ko-fi           |
        | ModMina       | gives €5.00 on Ko-fi, privately |
        | SubSam        | subscribes                      |
        | SubSam        | gives 5 subs                    |
        | Kettle_Kat    | gives 10 subs                   |
      And I test every alert
      And I send a test of £3.00 from Ko-fi
      And my stream ends
      Then the recap says:
        | what          | is                          |
        | Viewers       | 128 at most, 114 on average |
        | New followers | 14                          |
        | Subs          | 16, 15 of them gifts        |
        | Donations     | £20.00 and €5.00            |
        | Bits          | 800                         |
      And the recap's list to thank is:
        | who           |
        | Kettle_Kat    |
        | SubSam        |
        | VipVera       |
        | OtherStreamer |
        | Rookwood      |
      And the recap doesn't say "ModMina"

    @core @59/rehearsals-left-out
    Scenario: A rehearsal is in no recap, not even one my stream starts in the middle of
      Given I started a rehearsal
      And I press "Busy" in the Rehearsal bar
      And 1 minute passes
      When my stream starts
      And 5 minutes pass
      And Kettle_Kat follows me
      And my stream ends
      Then I have 1 recap
      And the recap says:
        | what          | is |
        | New followers | 1  |
        | Subs          | 0  |
        | Donations     | 0  |
      And the recap's list to thank is empty

    @core @59/banned-left-out
    Scenario: Somebody I ban leaves the recap and the end credits
      Given I am live
      And Rookwood cheered 100 bits
      And Kettle_Kat cheered 100 bits
      When I ban Rookwood
      Then the end credits have:
        | group              | line       |
        | Donations and bits | Kettle_Kat |
      When my stream ends
      Then the recap's list to thank is:
        | who        |
        | Kettle_Kat |
      And the end credits don't say "Rookwood"

    @core @59/planned-and-done-minutes
    Scenario: The recap has each part of my show, planned and done
      Given everything the pre-show check looks at is fine
      And I am live
      And my show "Friday" has the parts:
        | part          | planned   |
        | Starting soon | 2 minutes |
        | Gameplay      |           |
      When I press "Start show"
      And 3 minutes pass
      And I press "Next"
      And 1 minute passes
      And my stream ends
      Then the recap has the parts:
        | part          | planned | done |
        | Starting soon | 2       | 3    |
        | Gameplay      |         | 1    |

    @by-hand @to-build @59/real-stream-recap @show/watch-a-real-moment @show/wild-chat-on-real-twitch
    Scenario: The recap of a real stream
      Given I stream on Twitch for at least 15 minutes, with followers, subs, bits and an anonymous donation
      When I press "Marker", and later four friends send the same line within a minute
      And I end the stream
      Then a Windows message says "Your recap is ready"
      And its numbers match what happened, and the anonymous name shows nowhere
      And my past stream on Twitch has a marker at both moments
      When I press "Watch on Twitch" on my own marker
      Then my past stream opens in the browser, a few seconds before I pressed it

  Rule: One stream, one recap

    @core @59/short-drop-one-recap @show/no-recap-while-back-on
    Scenario: Coming back within 10 minutes is the same stream
      Given I have been live for 85 minutes
      And Kettle_Kat cheered 800 bits
      When my stream ends
      Then I have 1 recap
      When my stream comes back within 10 minutes
      Then I have 0 recaps
      When 5 minutes pass
      And my stream ends
      Then the recap says:
        | what               | is         |
        | Length             | 1 h 30 min |
        | Donations and bits | 800 bits   |
      And I have 1 recap

    @core @show/new-stream-new-recap
    Scenario: Coming back after 11 minutes is a new stream
      Given I am live
      And Kettle_Kat cheered 800 bits
      When my stream ends
      And 11 minutes pass
      And my stream starts
      Then I have 1 recap
      And the end credits have nobody in them
      When my stream ends
      Then I have 2 recaps

    @core @show/closed-when-the-stream-ended @show/recap-over-a-restart
    Scenario: Closing ShowSteward during the stream loses nobody, even when the stream ends meanwhile
      Given I am live
      And Kettle_Kat followed me
      When 2 hours pass
      And Rookwood says "hello" in chat
      And I close ShowSteward
      And I start ShowSteward
      Then the end credits have:
        | group                 | line       |
        | New followers         | Kettle_Kat |
        | Everybody who chatted | Rookwood   |
      When I close ShowSteward
      And my stream ends
      And 1 day passes
      And I start ShowSteward
      Then the recap says:
        | what          | is  |
        | Length        | 2 h |
        | New followers | 1   |

  Rule: Keeping them

    @core @show/old-recaps-go
    Scenario Outline: Recaps go when they are older than I keep them
      Given "Keep recaps for" is set to "<how long>"
      And I have a recap that is <age> old
      When ShowSteward restarts
      Then I have <left>

      Examples:
        | how long | age      | left     |
        | 3 months | 90 days  | 1 recap  |
        | 3 months | 92 days  | 0 recaps |
        | A year   | 366 days | 0 recaps |
        | For ever | 5 years  | 1 recap  |

    @core @show/posted-by-hand-is-enough
    Scenario Outline: A recap goes to Discord by itself after 10 minutes, unless I have posted it by then
      Given Discord gets each recap by itself, 10 minutes after the stream
      And I am live
      When my stream ends
      And <what I do>
      Then Discord has <at once> from me
      When 10 minutes pass
      Then Discord has 1 post from me

      Examples:
        | what I do                   | at once |
        | 1 minute passes             | 0 posts |
        | I post the recap to Discord | 1 post  |

    @core @show/recap-after-i-was-closed
    Scenario Outline: ShowSteward was closed when my stream ended, so its recap goes to Discord late, or not when it is too late
      Given Discord gets each recap by itself, 10 minutes after the stream
      And I am live
      When I close ShowSteward
      And my stream ends
      And <time>
      And I start ShowSteward
      And 11 minutes pass
      Then Discord has <posts> from me
      And Activity <says>

      Examples:
        | time            | posts   | says                                                                                 |
        | 20 minutes pass | 1 post  | doesn't say "wasn't posted to Discord"                                               |
        | 1 day passes    | 0 posts | says "wasn't posted to Discord because ShowSteward was closed. Post it from Recaps." |

    @core @show/deleted-recap-does-not-come-back
    Scenario: A recap I deleted never comes back, and never goes to Discord
      Given Discord gets each recap by itself, 10 minutes after the stream
      And past streams are switched off on Twitch
      And I am live
      When my stream ends
      And I delete the newest recap
      And ShowSteward restarts
      And 11 minutes pass
      Then I have 0 recaps
      And Discord has 0 posts from me
