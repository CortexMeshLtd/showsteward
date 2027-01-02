Feature: Telling everybody when I stream next

  Rule: Viewers ask in chat

    @core @54/schedule-typed-by-viewer
    Scenario: !schedule says when I stream next, once in 10 seconds, until I switch it off
      Given it is "Monday 4 January"
      And my schedule on Twitch is:
        | title                   | day       | starts | category  | how often  |
        | Building the nether hub | Wednesday | 19:00  | Minecraft | every week |
      When Kettle_Kat says "!schedule" in chat
      Then ShowSteward says "Next stream: Wednesday 6 January at 19:00 UK time. Building the nether hub, in Minecraft." in chat
      When 5 seconds pass
      And Rookwood says "!schedule" in chat
      Then nothing is said in chat
      When 10 seconds pass
      And Rookwood says "!schedule" in chat
      Then ShowSteward says "Next stream: Wednesday 6 January at 19:00 UK time. Building the nether hub, in Minecraft." in chat
      When I turn off "!schedule in chat"
      And 10 seconds pass
      And Kettle_Kat says "!schedule" in chat
      Then nothing is said in chat

    @core @show/schedule-answer-other-times
    Scenario Outline: !schedule always has an honest answer
      Given it is "Monday 4 January"
      And my schedule on Twitch is:
        | title                   | day       | starts | category  | how often  |
        | Building the nether hub | Wednesday | 19:00  | Minecraft | every week |
        | Charity build night     | Friday    | 19:00  | Minecraft | every week |
      When <this happens>
      And Kettle_Kat says "!schedule" in chat
      Then ShowSteward's answer in chat begins "<answer>"

      Examples:
        | this happens                                     | answer                                            |
        | I cancel the next "Building the nether hub"      | Next stream: Friday 8 January                     |
        | I set my holiday from "4 January" to "5 January" | On holiday until Tuesday 5 January. Next stream:  |
        | I delete everything from my schedule             | No stream is on the schedule right now.           |
        | my schedule has never been read                  | The schedule can't be read from Twitch right now. |

    @screen @54/schedule-command
    Scenario: The Schedule page shows what !schedule would say now
      Given it is "Monday 4 January"
      And my schedule on Twitch is:
        | title                   | day       | starts | category  | how often  |
        | Building the nether hub | Wednesday | 19:00  | Minecraft | every week |
      When I open the Schedule page
      And I press "Change the words" on "!schedule in chat"
      Then the Studio is open at "Commands, !schedule"
      When I type "See you {next_stream}" in "Reply"
      And I open the Schedule page
      Then "!schedule in chat" says "See you Wednesday 6 January at 19:00 UK time"

  Rule: A widget on my overlay

    @screen @54/next-stream-widget
    Scenario: Add it puts the widget on my overlay, and its page shows each change
      Given it is "Tuesday 5 January"
      And my schedule on Twitch is:
        | title                   | day       | starts | category  | how often  |
        | Building the nether hub | Wednesday | 19:00  | Minecraft | every week |
      When I open the Schedule page
      And I press "Add it" on "Next stream on your overlay"
      Then the Studio is open at "Overlay layouts, Next stream"
      And the preview shows "Next stream"
      And the preview shows "Tomorrow 19:00"
      And the preview shows "Building the nether hub · Minecraft"
      When I set "Title" to "See you"
      Then the preview shows "See you"
      When I turn off "Show the category"
      Then the preview shows "Building the nether hub"
      And the preview doesn't show "Minecraft"
      And the preview doesn't show "UK time"
      When I turn on "Say the time zone"
      Then the preview shows "Tomorrow 19:00 UK time"
      When I turn off "Show the stream's title"
      Then the preview doesn't show "Building the nether hub"

    @screen @54/widget-over-midnight @show/real-widget-over-midnight
    Scenario: Tomorrow becomes Today at midnight, and a stream that is gone is not promised
      Given it is "Tuesday 5 January 23:59"
      And my schedule on Twitch is:
        | title                   | day       | starts | category  | how often  |
        | Building the nether hub | Wednesday | 19:00  | Minecraft | every week |
      When I open my overlay
      Then on stream, "Next stream" says "Tomorrow 19:00"
      When 1 minute passes
      Then on stream, "Next stream" says "Today 19:00"
      When I delete everything from my schedule
      Then on stream, "Next stream" isn't showing

    @screen @show/next-stream-widget-empty-or-away
    Scenario Outline: On holiday, the widget says so with the first stream after it
      Given my holiday is until "Sunday 24 January"
      And my next stream is on "<next>"
      When I open my overlay
      Then on stream, "Next stream" says "<next>"
      And on stream, "Next stream" says "<holiday>"

      Examples:
        | next                 | holiday                            |
        | Monday 25 January    | On holiday until then              |
        | Wednesday 27 January | On holiday until Sunday 24 January |

  Rule: Me, on the dashboard

    @screen @54/top-bar-next-stream
    Scenario: The top bar says when I stream next, and pressing it says more
      Given it is "Monday 4 January"
      And my schedule on Twitch is:
        | title                   | day       | starts | category  | how often  | running order |
        | Building the nether hub | Wednesday | 19:00  | Minecraft | every week | Charity night |
      When I open the dashboard
      Then the dashboard says "Next stream Wed 19:00"
      When I press "Next stream Wed 19:00"
      Then the page says:
        | words                               |
        | Building the nether hub · Minecraft |
        | Uses Charity night                  |
      And I can press "Open the schedule"
      When I press "Cancel this one"
      Then I am asked "Cancel Wednesday's stream?"

    @screen @show/next-stream-only-while-near
    Scenario Outline: The top bar only speaks of a stream that is near, and never while I am live
      Given it is "Monday 4 January 12:00"
      And <how it is>
      And my next stream is on "<next>"
      When I open the dashboard
      Then the dashboard <says> "<words>"

      Examples:
        | how it is                             | next                          | says        | words                   |
        | I am not live                         | Monday 4 January at 19:00     | says        | Next stream today 19:00 |
        | I am not live                         | Tuesday 12 January at 19:00   | doesn't say | Next stream             |
        | I am live                             | Wednesday 6 January at 19:00  | doesn't say | Next stream             |
        | my holiday is until "Sunday 24 January" | Monday 25 January at 19:00 | says        | On holiday until Sun 24 Jan |

  Rule: Getting ready for tonight

    @core @54/due-running-order-and-title
    Scenario: Two hours before a stream its running order is picked, unless I pick another or am live
      Given my schedule on Twitch is:
        | title               | day              | starts | how often  | running order |
        | Charity build night | Friday, Saturday | 19:00  | every week | Charity night |
      And the running order "Survival" is picked
      When it is "Friday 16:59"
      Then the running order "Survival" is picked
      When it is "Friday 17:00"
      Then the running order "Charity night" is picked
      When I pick the running order "Survival"
      And it is "Friday 18:00"
      And ShowSteward restarts
      Then the running order "Survival" is picked
      When my stream starts
      And it is "Saturday 17:00"
      Then the running order "Survival" is picked

    @screen @show/offer-tonights-title
    Scenario: The running order panel offers tonight's title and category, and says when they are set
      Given my schedule on Twitch is:
        | title               | day    | starts | category  | how often  | running order |
        | Charity build night | Friday | 19:00  | Minecraft | every week | Charity night |
      And my title is "Bedtime"
      And my category is "Art"
      When it is "Friday 17:00"
      Then the Running order panel says 'Picked for tonight, 19:00. Title on Twitch is still "Bedtime", in Art.'
      When I press "Use tonight's"
      Then I am told "Title and category are now the schedule's"

    @core @show/use-tonights-title
    Scenario: Tonight's title and category go to Twitch only when I press for them
      Given my schedule on Twitch is:
        | title               | day              | starts | category  | how often  | running order |
        | Charity build night | Friday, Saturday | 19:00  | Minecraft | every week | Charity night |
      And my title is "Bedtime"
      And my category is "Art"
      When it is "Friday 17:00"
      And my stream starts
      Then my title is "Bedtime"
      And my category is "Art"
      And "Use tonight's" isn't offered
      When my stream ends
      And it is "Saturday 17:00"
      Then "Use tonight's" is offered
      When I press "Use tonight's"
      Then my title is "Charity build night"
      And my category is "Minecraft"
      And "Use tonight's" isn't offered
