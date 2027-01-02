Feature: End credits roll on my ending scene

  Rule: Rolling

    @screen @59/credits-roll-once @show/credits-start-again-with-the-layout @show/newcomer-while-credits-roll
    Scenario: They roll once and stay on the last card, and roll again when the layout comes back
      Given my layout "Ending" has end credits
      And I am live on Friday 18 December
      And my next stream is on "Wednesday 23 December at 19:00"
      And Kettle_Kat followed me
      And SubSam subscribed at tier 1
      When the layout "Ending" comes on
      Then viewers see these, rolling from the top:
        | words                  |
        | Thank you for watching |
        | Kettle_Kat             |
        | SubSam                 |
      When 5 seconds pass
      And Rookwood follows me
      Then Rookwood is in the credits, under "New followers"
      And the credits go on from where they were
      When the credits have rolled
      Then the last card stays, and says "See you on Wednesday", with "19:00 UK time"
      When the layout "Ending" goes, and comes on again
      Then the credits roll from the top

    @screen @real-overlay @show/credits-go-round-again @show/credits-wait-for-the-ending-scene @59/moving-pictures-off @show/credits-with-nobody-in-them
    Scenario: With nobody to thank and animations switched off on this PC they still roll, round and round if I like
      Given my layout "Ending" has end credits
      And animation effects are switched off in Windows
      And "Go round again" is on
      And nobody has taken part in this stream
      And OBS has had the layout "Ending" open for 45 seconds
      When the layout "Ending" comes on
      Then viewers see these, rolling from the top:
        | words                  |
        | Thank you for watching |
        | See you next time      |
      And no group without names is there
      When the credits have rolled
      And 10 seconds pass
      Then the credits roll from the top

    @screen @show/last-card-says-when
    Scenario Outline: The last card says when I am back
      Given today is Monday 4 January
      And my next stream is on "<next stream>"
      When the last card comes up
      Then it says "<words>"

      Examples:
        | next stream               | words                        |
        | Monday 4 January at 22:00 | See you today                |
        | Tuesday 5 January         | See you tomorrow             |
        | Wednesday 6 January       | See you on Wednesday         |
        | Monday 25 January         | See you on Monday 25 January |
        | no day at all             | See you next time            |

  Rule: Who is in them

    @core @show/who-is-in-the-credits @show/credits-never-say-amounts @show/credits-leave-out-me-and-bots @show/credits-over-a-short-drop
    Scenario: Everybody who took part has a line, never with an amount, through a short drop as well
      Given I am live
      When this happens on my stream:
        | who                            | what                          |
        | Kettle_Kat                     | follows                       |
        | SubSam                         | subscribes for the 14th month |
        | Rookwood                       | gives 5 subs                  |
        | Rookwood                       | gives £20.00 on Ko-fi         |
        | Kettle_Kat                     | cheers 800 bits               |
        | OtherStreamer                  | raids with 42 viewers         |
        | ModMina                        | chats                         |
        | I                              | chat                          |
        | a chat bot that is a moderator | chats                         |
      And my stream drops
      And my stream comes back within 10 minutes
      Then the end credits have:
        | group                 | line                            |
        | New followers         | Kettle_Kat                      |
        | Subscribers           | SubSam · 14 months              |
        | Gifted subs           | Rookwood · 5                    |
        | Donations and bits    | Rookwood                        |
        | Donations and bits    | Kettle_Kat                      |
        | Raids                 | OtherStreamer · with 42 viewers |
        | Looking after chat    | ModMina                         |
        | Everybody who chatted | ModMina                         |
      And the end credits don't say "20" or "800"

    @core @show/credits-through-family-friendly
    Scenario: Names go through family friendly, and my own words don't
      Given I am live
      And "Family friendly" is on
      And "First line" is set to "Bloody good stream"
      When somebody with a rude name follows me
      Then the end credits have:
        | group         | line               |
        |               | Bloody good stream |
        | New followers | A viewer           |

    @core @show/credits-in-a-rehearsal
    Scenario: A rehearsal fills them with pretend people, only while it runs
      Given I started a rehearsal
      When I press "Follow" in the Rehearsal bar
      And I press "Sub" in the Rehearsal bar
      Then the pretend people are in the end credits
      When I end the rehearsal
      Then the end credits have nobody in them

    @by-hand @to-build @show/credits-of-a-real-stream
    Scenario: The credits of a real stream
      Given I streamed on Twitch, and my next stream is on my schedule
      When I switch OBS to my ending scene
      Then that stream's people roll by once, and it stays on the day of my next stream
