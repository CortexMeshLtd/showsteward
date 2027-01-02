Feature: Adding, moving and deleting scheduled streams

  Rule: Adding a stream

    @screen @54/one-off-stream
    Scenario: The form to add a stream, from its plus to a sign-in that ends
      Given my channel is an Affiliate
      And "Weekly build" is on my schedule on "Friday 19:00"
      When I open the Schedule page
      And I press "Add a stream on Tuesday"
      Then "Day" is set to "Tuesday"
      And "How often" is set to "Every week"
      When I press the key "Esc"
      And I press "Add a stream on Saturday"
      And I choose "Once"
      Then "Day" is the date of that Saturday
      When I type "Redstone Saturday" in "Title"
      And Twitch ends ShowSteward's sign-in
      Then I can't press "Add to Twitch"
      And the page says "No Twitch channel is signed in. Connect Twitch again to save this: what you typed stays here."
      And "Title" has the words "Redstone Saturday"
      When I sign in to Twitch as "OtherStreamer"
      Then "Add a stream" closes
      And the page shows the schedule of "OtherStreamer"

    @screen @show/one-off-only-for-affiliates
    Scenario: Once is only for Affiliates and Partners, and a refused stream keeps what I typed
      Given my channel isn't an Affiliate
      And "Charity build night" is on my schedule on "Saturday 19:00"
      When I open the Schedule page
      And I press "Add a stream on Saturday"
      Then I can't press "Once"
      And the page says "Twitch lets only Affiliates and Partners add a one-off stream."
      When I type "Redstone Saturday" in "Title"
      And I press "Add to Twitch"
      Then the page says 'This overlaps "Charity build night" on Saturdays at 19:00. Choose another time.'
      And "Title" has the words "Redstone Saturday"
      When I set "Starts" to "10:00"
      And I press "Add to Twitch"
      Then ShowSteward is asked to "Add a stream", with:
        | what   | is                |
        | Title  | Redstone Saturday |
        | Starts | 10:00             |
      And I am told "Added to Twitch"

    @screen @show/length-in-many-ways
    Scenario Outline: I can type how long it is in any way that makes sense
      Given I am on the Schedule page
      When I press "Add a stream" on "No streams on your schedule"
      And I type "a while" in "How long"
      And I press "Add to Twitch"
      Then the page says "Type how long it is, like 3 h or 90 min."
      When I type "<typed>" in "How long"
      And I press "Add to Twitch"
      Then ShowSteward is asked to "Add a stream", with:
        | what     | is     |
        | How long | <long> |

      Examples:
        | typed  | long               |
        | 3 h    | 3 hours            |
        | 2h30   | 2 hours 30 minutes |
        | 90 min | 1 hour 30 minutes  |
        | 1:30   | 1 hour 30 minutes  |
        | 3      | 3 hours            |

    @core @54/add-a-stream
    Scenario: A stream I add is on Twitch, from 30 minutes to 23 hours long
      Given nothing is on my schedule
      When I add to my schedule:
        | title            | category  | day     | starts | length             | how often  | running order |
        | Redstone Tuesday | Minecraft | Tuesday | 18:00  | 2 hours 30 minutes | every week | Charity night |
      Then my schedule on Twitch is:
        | title            | category  | day     | starts | length             | how often  | running order |
        | Redstone Tuesday | Minecraft | Tuesday | 18:00  | 2 hours 30 minutes | every week | Charity night |
      When I add to my schedule:
        | title     | day    | starts | length     | how often  |
        | Too short | Friday | 10:00  | 29 minutes | every week |
      Then I am told "A stream on Twitch's schedule lasts from 30 minutes to 23 hours."
      When I add to my schedule:
        | title    | day    | starts | length            | how often  |
        | Too long | Friday | 10:00  | 23 hours 1 minute | every week |
      Then I am told "A stream on Twitch's schedule lasts from 30 minutes to 23 hours."
      When I add to my schedule:
        | title    | day    | starts | length     | how often  |
        | Shortest | Monday | 10:00  | 30 minutes | every week |
        | Longest  | Friday | 00:00  | 23 hours   | every week |
      Then my schedule on Twitch is:
        | title            | day     | starts | length             |
        | Shortest         | Monday  | 10:00  | 30 minutes         |
        | Redstone Tuesday | Tuesday | 18:00  | 2 hours 30 minutes |
        | Longest          | Friday  | 00:00  | 23 hours           |

    @core @show/overlap-is-named
    Scenario: A time another weekly stream has is refused before anything is touched
      Given my schedule on Twitch is:
        | title     | day    | starts | length  | how often  |
        | Main show | Friday | 19:00  | 3 hours | every week |
      When I add to my schedule:
        | title    | day    | starts | length  | how often  |
        | Redstone | Friday | 18:00  | 3 hours | every week |
      Then I am told 'This overlaps "Main show" on Fridays at 19:00. Choose another time.'
      When I add to my schedule:
        | title   | day    | starts | length | how often  |
        | Warm-up | Friday | 18:00  | 1 hour | every week |
      And I change "Main show" on my schedule to have:
        | what   | is    |
        | Starts | 18:00 |
      Then I am told 'This overlaps "Warm-up" on Fridays at 18:00. Choose another time.'
      And "Main show" was never taken off my schedule

  Rule: Changing a stream

    @screen @54/change-weekly-stream @54/delete-weekly-stream
    Scenario: Changing and deleting a weekly stream both ask first
      Given my schedule on Twitch is:
        | title               | day    | starts | length  | how often  |
        | Charity build night | Friday | 19:00  | 5 hours | every week |
      When I open the Schedule page
      And I press "Charity build night"
      Then "Change this stream" opens
      And the page says "Changes count for every Friday. Twitch can't change one week only."
      When I set "Starts" to "20:00"
      And I press "Save on Twitch"
      Then I am asked "Move every Friday's stream to 20:00?"
      When I answer "Keep 19:00"
      Then "Save on Twitch" is in view
      And ShowSteward isn't asked to do anything
      When I press "Save on Twitch"
      And I answer "Move it"
      Then ShowSteward is asked to "Change a stream", with:
        | what   | is    |
        | Starts | 20:00 |
      When I press "Charity build night"
      And I press "Delete"
      Then I am asked "Delete every Friday's stream?"
      And I can press:
        | button              |
        | Keep them           |
        | Cancel the next one |
        | Delete them all     |

    @screen @show/cancel-the-next-or-delete-them-all
    Scenario: Cancelling the next one keeps the rest, and deleting takes them all
      Given my schedule on Twitch is:
        | title               | day    | starts | length  | how often  |
        | Charity build night | Friday | 19:00  | 5 hours | every week |
      When I open the Schedule page
      And I press "Charity build night"
      And I press "Delete"
      And I answer "Cancel the next one"
      And I answer "Cancel the stream"
      Then ShowSteward is asked to "Cancel a stream"
      When I press "Charity build night"
      And I press "Delete"
      And I answer "Delete them all"
      Then ShowSteward is asked to "Delete a stream"
      And I am told "Fridays are off your schedule"

    @core @show/weekly-stream-renamed
    Scenario: A weekly stream is added once, renamed, moved and deleted for every week, and never by halves
      Given nothing is on my schedule
      When I add to my schedule:
        | title    | day    | starts | length  | how often  |
        | Survival | Friday | 19:00  | 3 hours | every week |
      And Twitch does it, but its answer never arrives
      Then my schedule on Twitch is:
        | title    | day    | starts | length  | how often  |
        | Survival | Friday | 19:00  | 3 hours | every week |
      And I am told "Added to Twitch"
      When I change "Survival" on my schedule to have:
        | what  | is         |
        | Title | Boss night |
      Then my schedule on Twitch is:
        | title      | day    | starts | length  | how often  |
        | Boss night | Friday | 19:00  | 3 hours | every week |
      When I change "Boss night" on my schedule to have:
        | what   | is    |
        | Starts | 20:00 |
      Then my schedule on Twitch is:
        | title      | day    | starts | length  | how often  |
        | Boss night | Friday | 20:00  | 3 hours | every week |
      When Twitch can't be reached
      And I change "Boss night" on my schedule to have:
        | what   | is    |
        | Starts | 21:00 |
      Then I am told "ShowSteward could not read your schedule from Twitch, so nothing was changed. Try again in a moment."
      When Twitch answers again
      And I delete "Boss night" from my schedule
      Then nothing is on my schedule

    @core @show/refused-move-puts-the-old-one-back
    Scenario Outline: When Twitch refuses part of a move, I am told where I stand
      Given my schedule on Twitch is:
        | title    | day    | starts | length  | how often  |
        | Survival | Friday | 19:00  | 3 hours | every week |
      And Twitch refuses to "<do this>"
      When I change "Survival" on my schedule to have:
        | what   | is       |
        | Day    | <day>    |
        | Starts | <starts> |
        | Title  | <title>  |
      Then I am told "<words>"
      And "Survival" is on my schedule on "<then on>"

      Examples:
        | do this              | day      | starts | title      | words                                                                                                                                | then on                         |
        | take the new title   | Friday   | 20:00  | A bad word | Twitch would not take that title. Change it and try again. The old one is back on Friday at 19:00.                                    | Friday 19:00                    |
        | take the old one off | Saturday | 19:00  | Survival   | It is on your schedule at the new time, but Twitch would not take the old one off, so Friday at 19:00 is there too. Delete that one. | Friday 19:00 and Saturday 19:00 |
        | take the old one off | Friday   | 20:00  | Survival   | Twitch would not take the old one off, so nothing has moved. Try again in a moment.                                                  | Friday 19:00                    |

    @core @show/cancelled-week-stays-cancelled
    Scenario: A week I cancel is crossed out, and stays cancelled when I move the stream, or I am told that it is on
      Given it is "Monday 21 December"
      And my schedule on Twitch is:
        | title    | day    | starts | length  | how often  |
        | Survival | Friday | 19:00  | 3 hours | every week |
      When I cancel the next "Survival"
      Then my schedule on Twitch is:
        | title    | day    | starts | length  | how often  | cancelled          |
        | Survival | Friday | 19:00  | 3 hours | every week | Friday 25 December |
      And my next stream is on "Friday 1 January at 19:00"
      When I change "Survival" on my schedule to have:
        | what   | is    |
        | Starts | 20:00 |
      Then I am told "Friday 25 December stays cancelled."
      And my next stream is on "Friday 1 January at 20:00"
      When Twitch refuses to "cancel a week"
      And I change "Survival" on my schedule to have:
        | what   | is    |
        | Starts | 21:00 |
      Then I am told "Friday 25 December was cancelled and is on again. Cancel it once more if you are not streaming."

    @core @show/lost-stream-put-back
    Scenario: A stream lost on the way can be put back, even after a restart, or left off
      Given my schedule on Twitch is:
        | title    | day    | starts | length  | how often  | running order |
        | Survival | Friday | 19:00  | 3 hours | every week | Charity night |
      When Twitch loses "Survival" while I move it
      Then nothing is on my schedule
      When ShowSteward restarts
      And I press "Put it back"
      Then my schedule on Twitch is:
        | title    | day    | starts | length  | how often  | running order |
        | Survival | Friday | 19:00  | 3 hours | every week | Charity night |
      When Twitch loses "Survival" while I move it
      And I press "Leave it off"
      Then nothing is on my schedule
      And "Put it back" isn't offered

    @screen @show/lost-stream-said-on-the-page
    Scenario: The page says which stream was lost, and offers it back
      Given my schedule on Twitch is:
        | title    | day    | starts | length  | how often  |
        | Survival | Friday | 19:00  | 3 hours | every week |
      When Twitch loses "Survival" while I move it
      And I open the Schedule page
      Then the page says '"Survival" is not on your schedule'
      And the page says "It was on Fridays at 19:00. ShowSteward took it off to move it, and it isn't at its new time either."
      And I can press:
        | button       |
        | Put it back  |
        | Leave it off |

    @core @show/stream-weeks-ahead-deleted
    Scenario: A stream 8 weeks ahead can be deleted
      Given my schedule on Twitch is:
        | title        | day                      | starts | length  | how often |
        | Daily build  | every day until then     | 19:00  | 3 hours | every day |
        | Winter party | the Saturday 8 weeks off | 14:00  | 3 hours | once      |
      When I delete "Winter party" from my schedule
      Then my schedule on Twitch is:
        | title       | day                  | starts | length  | how often |
        | Daily build | every day until then | 19:00  | 3 hours | every day |
