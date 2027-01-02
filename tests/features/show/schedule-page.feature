Feature: My Twitch schedule in ShowSteward

  @screen @show/next-stream-cancelled-from-the-card
  Scenario: Cancelling the next stream from its card
    Given it is "Tuesday 12:00"
    And my schedule on Twitch is:
      | title                   | day       | starts | length | how often  |
      | Building the nether hub | Wednesday | 19:00  | 3 h    | every week |
    When I open the Schedule page
    And I press "Cancel this one"
    And I answer "Cancel the stream"
    Then ShowSteward is asked to "Cancel a stream"
    And I am told "Wednesday's stream is cancelled on Twitch"

  @screen @54/week-and-arrows @54/next-stream-cancelled
  Scenario: A week on the Schedule page, turned and turned back, and the next stream kept
    Given it is "Tuesday 12:00"
    And my schedule on Twitch is:
      | title                   | day       | starts | length | category  | how often       | running order | cancelled |
      | Building the nether hub | Wednesday | 19:00  | 3 h    | Minecraft | every week      |               |           |
      | Redstone club           | Thursday  | 19:00  | 3 h    | Minecraft | every week      |               | this week |
      | Charity build night     | Friday    | 19:00  | 5 h    | Minecraft | every week      | Charity night |           |
      | Trying your maps        | Saturday  | 14:00  | 2 h    | Minecraft | once            |               |           |
    When I open the Schedule page
    Then the week "21 to 27 December" has:
      | day       | time  | title                   | details         | marks                 |
      | Wednesday | 19:00 | Building the nether hub | Minecraft · 3 h | Weekly, Next          |
      | Thursday  | 19:00 | Redstone club           | Minecraft · 3 h | Cancelled this week   |
      | Friday    | 19:00 | Charity build night     | Minecraft · 5 h | Weekly, Charity night |
      | Saturday  | 14:00 | Trying your maps        | Minecraft · 2 h | Once                  |
    And the page says "3 streams this week"
    And I can't press "The week before"
    And "Next stream" says:
      | words                                         |
      | tomorrow                                      |
      | 19:00                                         |
      | Building the nether hub · Minecraft · 3 hours |
    When I press "The week after"
    Then the week "28 December to 3 January" has:
      | day       | time  | title                   |
      | Wednesday | 19:00 | Building the nether hub |
      | Thursday  | 19:00 | Redstone club           |
      | Friday    | 19:00 | Charity build night     |
    When I press "The week before"
    Then I can't press "The week before"
    When I press "Cancel this one"
    Then I am asked "Cancel Wednesday's stream?"
    And the page says "The weeks after stay as they are. ShowSteward can't bring it back afterwards."
    When I answer "Keep it"
    Then ShowSteward isn't asked to do anything

  @screen @54/page-and-place @54/empty-refused-or-lost
  Scenario: Schedule asks me to connect Twitch, and then to add a stream
    Given nothing is on my schedule
    And I am not signed in to Twitch
    When I open the Schedule page
    Then "Schedule" is below "Your show"
    And "Schedule" is below "Running order"
    And the page says "Connect Twitch to see your schedule"
    And I can press "Connect Twitch"
    And the page has no "Add a stream"
    When I sign in to Twitch as "comedymonkey"
    Then the page says "No streams on your schedule"
    When I press "Add a stream" on "No streams on your schedule"
    Then "Add a stream" opens

  @screen @show/schedule-without-permission
  Scenario: Without permission I can see my schedule, and one button allows the rest
    Given "Weekly build" is on my schedule on "Friday 19:00"
    And Twitch has not let ShowSteward "Schedule"
    When I open the Schedule page
    Then the week "14 to 20 December" has:
      | day    | time  | title        |
      | Friday | 19:00 | Weekly build |
    And "Twitch needs to allow this" has the buttons:
      | button                     |
      | Allow everything on Twitch |

  @screen @show/schedule-says-how-old-it-is
  Scenario: A schedule that couldn't be read again says how old it is
    Given "Weekly build" is on my schedule on "Friday 19:00"
    And my schedule was last read at "18:00"
    And Twitch can't be reached
    When I open the Schedule page
    Then the page says:
      | words                                   |
      | ShowSteward could not read your schedule |
      | This is how it was at 18:00.            |
    And the week "14 to 20 December" has:
      | day    | time  | title        |
      | Friday | 19:00 | Weekly build |
    And I can press "Read again"
    When Twitch answers again
    And 6 minutes pass
    Then the page has no "ShowSteward could not read your schedule"

  @core @show/only-the-next-one-can-be-cancelled
  Scenario Outline: Only the next one of a weekly stream can be cancelled, and in time
    Given my schedule on Twitch is:
      | title        | day    | starts | length | how often  |
      | Weekly build | Friday | 19:00  | 3 h    | every week |
    When it is "<now>"
    Then I <can> cancel the "Weekly build" of "<which one>"

    Examples:
      | now             | which one   | can   |
      | Friday 18:50    | today       | can   |
      | Friday 18:59:30 | today       | can't |
      | Friday 18:50    | next Friday | can't |
      | Friday 20:00    | next Friday | can't |
      | Friday 22:01    | next Friday | can   |

  @core @show/twitch-cancelled-the-wrong-week
  Scenario: If my stream begins while I cancel it, I am told which one Twitch cancelled
    Given it is "Friday 18 December 18:58"
    And my schedule on Twitch is:
      | title        | day    | starts | how often  |
      | Weekly build | Friday | 19:00  | every week |
    When I cancel the next "Weekly build"
    And Twitch only gets it at "19:01"
    Then I am told "Friday 18 December had begun by then, so Twitch cancelled Friday 25 December instead. ShowSteward can't bring that one back."

  @core @show/changed-on-twitch-itself
  Scenario: A change made on Twitch's own site shows here, and an unreadable schedule stays as it was
    Given my schedule on Twitch is:
      | title        | day    | starts | how often  | running order |
      | Weekly build | Friday | 19:00  | every week | Charity night |
    When I rename "Weekly build" to "Boss night" on Twitch's own site
    And I open the Schedule page
    Then my schedule on Twitch is:
      | title      | day    | starts | how often  | running order |
      | Boss night | Friday | 19:00  | every week | Charity night |
    When I rename "Boss night" to "Survival" on Twitch's own site
    And 31 minutes pass
    Then my schedule on Twitch is:
      | title    | day    | starts | how often  | running order |
      | Survival | Friday | 19:00  | every week | Charity night |
    When it is "Friday 18:00"
    And I open the Schedule page
    And Twitch can't be reached
    And 30 minutes pass
    Then my schedule was last read at "18:00"
    And "Survival" is on my schedule on "Friday 19:00"

  @by-hand @to-build @54/real-channel-changes @54/real-channel-holiday
  Scenario: My real channel page follows every change
    Given I am signed in to Twitch, and my channel hasn't allowed ShowSteward to change its schedule yet
    When I press "Allow everything on Twitch" and approve it on Twitch
    Then "Add a stream" opens the form
    When I add a weekly stream "Test", rename it, move it, cancel its next one, move it an hour, and delete it
    Then my channel page shows each change after I make it
    And the cancelled one stayed cancelled when I moved the stream an hour
    When a second account types "!schedule", and again after I cancel the first of two streams
    Then chat has the first stream, and then the one after it
    When I set a holiday that ends today, and leave ShowSteward open
    Then my channel page shows that I am away
    And tomorrow it no longer does
