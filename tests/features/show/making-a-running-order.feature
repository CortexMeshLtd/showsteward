Feature: Making a running order, and having more than one

  Rule: The first one

    @screen @52/nothing-made-yet @show/four-running-orders-to-start-from
    Scenario: With no show yet, the panel says what a running order is for and opens four to start from
      Given I have no shows
      When I add the Running order panel to my dashboard
      Then the Running order panel says "Plan your stream as parts, such as Starting soon, Chat and Gameplay. One button moves to the next, with its scene, music and messages."
      And I can press "Only check I'm ready"
      When I press "Make a running order"
      Then the Studio opens
      And the page says "Make your first running order"
      And "Just chatting" says "Starting soon, Chat, Ending"
      And I can press:
        | button          |
        | A normal stream |
        | Just chatting   |
        | With a break    |
        | Empty           |

    @core @52/make-first-one @show/parts-of-each-start @show/second-show-has-own-name
    Scenario: Each start comes with its own parts and the scenes I have for them, and a second one gets its own name
      Given I have no shows
      And OBS has the scenes:
        | scene         |
        | Starting soon |
        | Chat          |
        | Gameplay      |
      When I make a show from "A normal stream"
      Then my show "Normal stream" has the parts:
        | part          | scene         |
        | Starting soon | Starting soon |
        | Chat          | Chat          |
        | Gameplay      | Gameplay      |
        | Ending        |               |
      And the part "Ending" does nothing yet
      When I make a show from "Just chatting"
      Then my show "Just chatting" has the parts:
        | part          |
        | Starting soon |
        | Chat          |
        | Ending        |
      When I make a show from "With a break"
      Then my show "With a break" has the parts:
        | part          |
        | Starting soon |
        | Gameplay      |
        | Break         |
        | Gameplay      |
        | Ending        |
      When I make a show from "Empty"
      Then my show "New show" has no parts
      When I make a show from "A normal stream"
      Then my shows are:
        | name            |
        | Normal stream   |
        | Just chatting   |
        | With a break    |
        | New show        |
        | Normal stream 2 |
      And the show "Normal stream" is as I left it

    @core @show/part-finds-its-scene
    Scenario Outline: A part finds a scene with a name like its own
      Given OBS has the scenes:
        | scene   |
        | <scene> |
      When I make a show from "<start>"
      Then the part "<part>" switches to the scene "<switches to>"

      Examples:
        | scene            | start           | part          | switches to      |
        | Intro            | A normal stream | Starting soon | Intro            |
        | Just Chatting    | A normal stream | Chat          | Just Chatting    |
        | 01 - Game (main) | A normal stream | Gameplay      | 01 - Game (main) |
        | Goodbye          | A normal stream | Ending        | Goodbye          |
        | Weekend          | A normal stream | Ending        | none             |
        | My BRB screen    | With a break    | Break         | My BRB screen    |
        | Breakdown        | With a break    | Break         | none             |

    @core @show/made-while-obs-is-closed
    Scenario: A show can be made while OBS is closed, and its parts do nothing yet
      Given OBS is closed
      When I make a show from "A normal stream"
      Then my show "Normal stream" has the parts:
        | part          | scene |
        | Starting soon |       |
        | Chat          |       |
        | Gameplay      |       |
        | Ending        |       |

  Rule: Which one the dashboard starts

    @screen @show/panel-lists-the-parts @show/panel-of-a-show-without-parts @show/no-other-show-while-one-runs
    Scenario: The panel lists the parts of the show I pick, and has no menu while one runs
      Given I am not live
      And my show "Friday" has the parts:
        | part          |
        | Starting soon |
        | Chat          |
        | Gameplay      |
        | Ending        |
      And I have the show "New show"
      And my show "New show" has no parts yet
      And the running order "Friday" is picked
      When I open the dashboard
      Then the list "Parts, in order" has:
        | part          |
        | Starting soon |
        | Chat          |
        | Gameplay      |
        | Ending        |
      And "Rehearse" and "Start show" are under it
      When I choose "New show" for "Which show"
      Then the Running order panel says "New show has no parts yet."
      And I can press "Add its parts"
      When I choose "Friday" for "Which show"
      And I press "Start show"
      Then the Running order panel says "Friday"
      And the page has no "Which show"

    @core @show/copy-a-show
    Scenario: A copy of a show does all the show does, and is a show of its own
      Given my show "Friday" has the parts:
        | part          | scene         | says   |
        | Starting soon | Starting soon |        |
        | Chat          | Chat          | Hello! |
      When I make a copy of the show "Friday"
      Then my show "Friday copy" has the parts:
        | part          | scene         | says   |
        | Starting soon | Starting soon |        |
        | Chat          | Chat          | Hello! |
      When I rename the part "Chat" to "Chat time" in the show "Friday copy"
      Then the show "Friday" is as I left it

    @screen @show/two-deleted-shows-back-in-place
    Scenario: Undo for two shows puts each back in its place
      Given I have these shows:
        | name          | its part Chat says |
        | Charity night | Welcome!           |
        | Friday        | Hello!             |
        | Sunday        | Morning!           |
      When I delete the show "Friday"
      And I delete the show "Sunday"
      And I press "Undo" on "Friday deleted"
      And I press "Undo" on "Sunday deleted"
      Then my shows are:
        | name          | its part Chat says |
        | Charity night | Welcome!           |
        | Friday        | Hello!             |
        | Sunday        | Morning!           |

    @core @show/undo-a-deleted-show @show/next-show-picked-after-delete @show/undo-brings-the-pick-back @show/undo-keeps-my-later-pick @show/shows-kept-after-a-restart @show/pick-another-show
    Scenario: Deleting the show that is picked, putting it back, and starting the one I picked since
      Given everything the pre-show check looks at is fine
      And I have these shows:
        | name          | its part Chat says |
        | Charity night | Welcome!           |
        | Friday        | Hello!             |
        | Sunday        | Morning!           |
      And the running order "Friday" is picked
      When I delete the show "Friday"
      Then the running order "Sunday" is picked
      When I press "Undo"
      Then the running order "Friday" is picked
      And my shows are:
        | name          | its part Chat says |
        | Charity night | Welcome!           |
        | Friday        | Hello!             |
        | Sunday        | Morning!           |
      When I delete the show "Friday"
      And I pick the running order "Charity night"
      And I press "Undo"
      Then the running order "Charity night" is picked
      When ShowSteward restarts
      Then the running order "Charity night" is picked
      And my shows are:
        | name          | its part Chat says |
        | Charity night | Welcome!           |
        | Friday        | Hello!             |
        | Sunday        | Morning!           |
      When I press "Start show"
      Then Activity says 'The show "Charity night" started.'

    @core @show/no-other-show-while-one-starts
    Scenario: I can't pick another show while one is starting
      Given I have these shows:
        | name          |
        | Friday        |
        | Charity night |
      And the running order "Friday" is picked
      And my microphone picks up "nothing"
      When I press "Start show"
      And I pick the running order "Charity night"
      Then I am told "A show is starting. Choose another once that is done."
      And the running order "Friday" is picked

    @screen @show/most-shows @show/most-parts-in-a-show
    Scenario: I can have 30 shows, and 40 parts in each
      Given I have 30 shows
      And my show "Friday" has 40 parts
      When I open the show "Friday"
      Then I can't press "New show", as "You can have 30 shows"
      And I can't press "Add a part", as "A show can have 40 parts"

    @screen @show/planned-time-of-a-show
    Scenario Outline: The show says how long it is planned for
      Given my show "Friday" has the parts:
        | part          | planned         |
        | Starting soon | <starting soon> |
        | Chat          | <chat>          |
        | Gameplay      | <gameplay>      |
        | Ending        | <ending>        |
      When I open the Running order page
      Then "Friday" says "<words>"

      Examples:
        | starting soon | chat       | gameplay    | ending     | words                        |
        | 10 minutes    | 25 minutes | 110 minutes | 10 minutes | 4 parts · 2 h 35 min         |
        |               |            | 110 minutes |            | 4 parts · 1 h 50 min planned |
        |               |            |             |            | 4 parts                      |
