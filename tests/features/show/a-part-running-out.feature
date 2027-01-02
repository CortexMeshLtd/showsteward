Feature: When a part's time is up

  Background:
    Given my show "Friday" has the parts:
      | part          | scene         | planned    | moves on by itself |
      | Starting soon | Starting soon | 10 minutes | yes                |
      | Chat          | Chat          | 10 minutes | yes                |
      | Gameplay      | Gameplay      | 10 minutes | no                 |
      | Break         | Break         |            | no                 |
      | Ending        | Ending        | 5 minutes  | yes                |

  Rule: Moving on by itself

    @core @show/part-moves-on-by-itself @show/last-part-never-ends-by-itself
    Scenario: A part moves on by itself when its time is up, and the last one never ends the show
      Given I am live
      And the show is in the part "Starting soon"
      When 9 minutes pass
      Then the show is in the part "Starting soon"
      When 1 minute passes
      Then the show is in the part "Chat"
      And Activity says "The show moved on to Chat by itself."
      When I press "Go to Ending now"
      And 6 minutes pass
      Then the show is in the part "Ending"

    @core @show/stay-here @show/undo-stay-here
    Scenario: Stay here keeps me in the part until I press Next, and Undo lets it move on again
      Given the show is in the part "Starting soon"
      When 595 seconds pass
      And I press "Stay here"
      And 2 minutes pass
      Then the show is in the part "Starting soon"
      When I press "Undo"
      Then I have a minute to press "Stay here"
      When 1 minute passes
      Then the show is in the part "Chat"
      When I press "Back"
      And 9 minutes pass
      And I press "Stay here"
      And 2 minutes pass
      Then the show is in the part "Starting soon"
      When I press "Next"
      Then the show is in the part "Chat"

    @core @show/open-question-stops-moving-on @show/panic-holds-the-show @show/a-minute-after-panic
    Scenario: A question and Panic hold the show, and each then leaves me a minute
      Given my panic button switches to the scene "BRB"
      And the show is in the part "Starting soon"
      When I press "End show"
      And 11 minutes pass
      Then the show is in the part "Starting soon"
      When I answer "Keep going"
      Then I have a minute to press "Stay here"
      When I set off panic
      And I press "Next"
      And 2 minutes pass
      Then the show is in the part "Starting soon"
      And the scene on air is "BRB"
      When I undo panic
      Then I have a minute to press "Stay here"
      When 1 minute passes
      Then the show is in the part "Chat"

    @core @show/panic-in-the-middle-of-a-part
    Scenario: What a part hadn't begun when I set off panic is done after Undo
      Given the part "Starting soon" does:
        | what                   | is             |
        | Wait a moment          | 5 seconds      |
        | Send a message in chat | We start soon! |
      And the show is in the part "Starting soon"
      When I set off panic
      And 10 seconds pass
      Then nothing is said in chat
      When I undo panic
      Then ShowSteward says "We start soon!" in chat
      And the show says this didn't work:
        | what              | why                          | button    |
        | This didn't work. | The panic button stopped it. | Try again |

  Rule: On the dashboard

    @screen @52/the-clock @show/stay-here-pressed-twice
    Scenario: The last minute offers Stay here, and pressing it twice on the keyboard doesn't move on
      Given the show has been in the part "Starting soon" for 9:00
      When I open the dashboard
      Then the Running order panel says "Moves on to Chat by itself"
      When I go to "Stay here" with the keyboard
      And I press the key "Enter"
      And I press the key "Enter"
      Then I am told "Staying in Starting soon until you press Next"
      And I can press "Undo"
      And the show is in the part "Starting soon"

    @screen @show/running-over-in-amber @show/panel-says-panic-holds-it @show/part-without-a-length
    Scenario: The clock of a part that waits for me counts up in amber, through a panic too
      Given the show has been in the part "Gameplay" for 14:10
      When I open the dashboard
      Then the Running order panel says:
        | words       |
        | +4:10       |
        | over 10 min |
      And "+4:10" is amber
      And the show is in the part "Gameplay"
      When I set off panic
      Then the Running order panel says "Panic is on. Next and Back wait until you undo it."
      And the part's clock goes on counting up, in amber
      When I undo panic
      And I press "Next: Break"
      Then the Running order panel says "Break"
      And I can press "Next: Ending"
      And the Running order panel has no clock and no bar

    @screen @show/screen-reader-on-a-running-show
    Scenario: A screen reader says each part once, and never the seconds
      Given the show is in the part "Starting soon"
      And the dashboard is open
      And a screen reader is on
      When I press "Next: Chat"
      And 10 seconds pass
      Then a screen reader has only said "Now in Chat, part 2 of 5. Planned for 10 minutes."

  Rule: When the PC sleeps

    @core @show/pc-slept-during-a-part @show/pc-slept-for-hours
    Scenario: After a short sleep only one part goes by, and a long one ends a show that isn't on stream
      Given I am not live
      And the show is in the part "Starting soon"
      When my PC sleeps for 25 minutes
      Then I have a minute to press "Stay here"
      When 1 minute passes
      Then the show is in the part "Chat"
      When my PC sleeps for 3 hours
      Then no show is running
      And Activity says 'The show "Friday" ended, as it was last running more than 2 hours ago.'

    @screen @show/real-sleep-and-real-clock
    Scenario: The part's clock is right as soon as my PC wakes up
      Given the show has been in the part "Starting soon" for 9:30
      And the dashboard is open
      When 30 seconds pass
      Then the Running order panel says:
        | words          |
        | Chat           |
        | 10:00          |
        | left of 10 min |
      When my PC sleeps for 5 minutes
      Then the Running order panel says "5:00"
