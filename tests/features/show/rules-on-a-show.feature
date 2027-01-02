Feature: Rules that follow a show, and rules that move it

  Background:
    Given everything the pre-show check looks at is fine
    And my show "Friday" has the parts:
      | part          | scene         |
      | Starting soon | Starting soon |
      | Chat          | Chat          |
      | Gameplay      | Gameplay      |
      | Ending        | Ending        |

  Rule: Rules that start with the show

    @screen @show/show-triggers-in-the-list @show/rule-on-one-part-reads-well
    Scenario: Making a rule on one part of my show
      Given I am making a rule on the Automation page
      When I open "Add a trigger"
      Then the list "Running order" has:
        | trigger                   |
        | The show starts           |
        | A part of the show starts |
        | The show ends             |
      When I choose "A part of the show starts"
      And I choose "Friday" for "Which show"
      And I choose "2. Chat" for "Which part"
      Then the page says 'The part "Chat" of "Friday" starts'
      And the page says:
        | words               |
        | This trigger gives: |
        | {show}              |
        | {part}              |

    @core @52/rules-on-show-parts @show/rule-on-the-start @show/rules-on-start-and-end @show/going-back-starts-the-part-again @show/restart-starts-no-rule
    Scenario: Rules run once at the start, at the end and each time their part starts, but not after a restart
      Given I have these rules:
        | name  | runs when                          | says in chat   |
        | Start | the show starts                    | Off we go!     |
        | Part  | the part "Chat" of "Friday" starts | {show}: {part} |
        | End   | the show ends                      | Bye!           |
      When I press "Start show"
      Then ShowSteward says "Off we go!" in chat
      When I press "Next"
      And I press "Next"
      Then ShowSteward has said "Friday: Chat" in chat 1 time
      When I press "Back"
      Then ShowSteward has said "Friday: Chat" in chat 2 times
      When ShowSteward restarts
      Then the show is in the part "Chat"
      And ShowSteward has said "Friday: Chat" in chat 2 times
      When I press "End show"
      And I answer "End show"
      Then ShowSteward has said "Bye!" in chat 1 time
      And ShowSteward has said "Off we go!" in chat 1 time

  Rule: Rules that move the show

    @core @show/rule-moves-the-show @show/rule-with-no-show-running
    Scenario: A command moves the show on, and says why when no show is running
      Given I have the command "!next", with:
        | what           | is                    |
        | Does           | Next part of the show |
        | Who can use it | Only me               |
      When I say "!next" in chat
      Then the rule's run says "No show is running."
      When I press "Start show"
      And 2 seconds pass
      And I say "!next" in chat
      Then the show is in the part "Chat"
      And Activity says "The show moved on to Chat by a rule."

    @core @show/show-cannot-move-itself
    Scenario Outline: A rule the show itself started can't move the show
      Given I have the rule "Onward", with:
        | what      | is                    |
        | Runs when | <runs when>           |
        | Step 1    | Wait: 2 seconds       |
        | Step 2    | Next part of the show |
      When I press "Start show"
      And 10 seconds pass
      Then the show is in the part "Starting soon"
      And the rule "Onward" runs 1 time

      Examples:
        | runs when                                 |
        | a part of the show starts                 |
        | the show starts                           |
        | the part "Starting soon" runs it          |
        | OBS switches to the scene "Starting soon" |

    @core @show/part-cannot-move-the-show
    Scenario: A part can't be given a step that moves the show
      When I add "Next part of the show" to the part "Chat"
      Then I am told "A part can't start, move or end the running order itself."
      And the show "Friday" is as I left it

    @core @show/rules-cannot-race-through-a-show
    Scenario: Rules can move the show 10 times a minute at most
      Given I have the rule "Round", which moves the show on and back in turn
      And the show is in the part "Starting soon"
      When the rule "Round" runs 30 times within 1 minute
      Then the show has moved 10 times
