Feature: Running a show

  Background:
    Given everything the pre-show check looks at is fine
    And my show "Friday" has the parts:
      | part          | scene         | says           |
      | Starting soon | Starting soon | We start soon! |
      | Chat          | Chat          | Hello!         |
      | Gameplay      | Gameplay      |                |
      | Ending        | Ending        |                |

  Rule: From its start to its end

    @core @show/show-starts-in-its-first-part @show/next-does-the-next-part @show/back-does-the-part-before @show/new-show-does-it-all-again
    Scenario: Start show, Next and Back, and the same show once more
      When I press "Start show"
      Then the scene on air is "Starting soon"
      And ShowSteward says "We start soon!" in chat
      And Activity says 'The show "Friday" started.'
      When I press "Next"
      Then the scene on air is "Chat"
      And ShowSteward says "Hello!" in chat
      And Activity says "The show moved on to Chat."
      When I press "Next"
      And I press "Back"
      Then the scene on air is "Chat"
      And ShowSteward has said "Hello!" in chat 1 time
      When I press "End show"
      And I answer "End show"
      And I press "Start show"
      Then the scene on air is "Starting soon"
      And ShowSteward has said "We start soon!" in chat 2 times

    @core @show/go-to-any-part @show/moved-parts-run-in-their-new-order
    Scenario: The parts run in the order I put them in, and I can go straight to any of them
      Given I moved "Gameplay" above "Chat"
      And the show is in the part "Starting soon"
      When I press "Next"
      Then the scene on air is "Gameplay"
      When I press "Go to Ending now"
      Then the scene on air is "Ending"
      And ShowSteward has said "Hello!" in chat 0 times

    @core @show/ending-early-asks @show/end-show-leaves-everything-as-it-is
    Scenario: End show asks before the last part, and leaves the stream, the scene and the music as they are
      Given I am live
      And music is playing
      And the show is in the part "Gameplay"
      When I press "End show"
      Then I am asked "End the show now?"
      And the show is in the part "Gameplay"
      When I answer "Keep going"
      And I press "Next"
      And I press "End show"
      Then I am not asked anything
      And no show is running
      And I am live
      And the scene on air is "Ending"
      And music is playing
      And Activity says 'The show "Friday" ended.'

  Rule: What is done again, and what is not

    @core @show/once-a-show @show/done-again-on-back
    Scenario: Going back does the scene, the music and the title again, and never what can't be taken back
      Given I am live
      And my channel is an Affiliate
      And Discord is connected
      And my music is in every scene in OBS
      And I have the playlist "Cosy building"
      And I have the counter "Streams"
      And the part "Chat" does:
        | what                | is            |
        | Switch scene        | Chat          |
        | Music               | Cosy building |
        | Title               | Catching up   |
        | Start a poll        | Which map?    |
        | Make a clip         |               |
        | Shout out a channel | OtherStreamer |
        | Add to a counter    | Streams       |
        | Post to Discord     | We are live!  |
        | Run a program       | lights.exe    |
      And the part "Gameplay" does:
        | what         | is       |
        | Switch scene | Gameplay |
        | Music        | Stop     |
        | Title        | Building |
      And the show is in the part "Chat"
      Then the playlist "Cosy building" plays
      When I press "Next"
      Then the music is paused
      And my title is "Building"
      When I press "Back"
      Then the scene on air is "Chat"
      And the playlist "Cosy building" plays
      And my title is "Catching up"
      And ShowSteward has done these:
        | what                | times |
        | Start a poll        | 1     |
        | Make a clip         | 1     |
        | Shout out a channel | 1     |
        | Add to a counter    | 1     |
        | Post to Discord     | 1     |
        | Run a program       | 1     |

    @core @show/moving-on-drops-the-rest
    Scenario: Moving on leaves out what the old part hadn't begun
      Given the part "Starting soon" does:
        | what                   | is             |
        | Wait a moment          | 5 seconds      |
        | Send a message in chat | We start soon! |
      And the show is in the part "Starting soon"
      When I press "Next"
      Then the scene on air is "Chat"
      When 10 seconds pass
      Then ShowSteward has said "We start soon!" in chat 0 times

  Rule: With hotkeys and a deck

    @core @show/start-or-end-with-one-key @show/start-or-end-pressed-twice
    Scenario: One key starts the show and ends it, and pressed twice by accident it counts once
      When I press the hotkey "Start or end the show"
      And I press the hotkey "Start or end the show"
      Then the show is in the part "Starting soon"
      And I am not asked anything
      When 2 seconds pass
      And I press the hotkey "Start or end the show"
      Then I am asked "End the show now?"
      When I answer "Keep going"
      And I press "Go to Ending now"
      And I press the hotkey "Start or end the show"
      And I press the hotkey "Start or end the show"
      Then I am not asked anything
      And no show is running

    @core @show/two-quick-hotkeys-are-one @show/activity-says-what-moved-the-show
    Scenario: Two quick presses move the show one part, and Activity says what moved it
      Given the show has been in the part "Starting soon" for 0:10
      When I press the hotkey "Next part"
      And I press the hotkey "Next part"
      Then the show is in the part "Chat"
      When 2 seconds pass
      And I press "Next part" on my deck
      And I press "Next part" on my deck
      Then the show is in the part "Gameplay"
      When I press "Back"
      Then Activity says "The show went back to Chat."
      When I press "Next"
      And 2 seconds pass
      And I press the hotkey "Back to the part before"
      Then Activity says "The show went back to Chat with a hotkey."
      When I press "Next"
      And 2 seconds pass
      And I press "Back to the part before" on my deck
      Then Activity says "The show went back to Chat from a deck."

    @core @show/hotkey-with-no-show-made @show/no-start-during-panic
    Scenario Outline: When a deck button can't start the show, it says why
      Given <how it is>
      When I press "Start or end the show" on my deck
      Then I am told "<why>"
      And no show is running

      Examples:
        | how it is                   | why                                                                      |
        | I deleted the show "Friday" | There is no running order yet. Make one in the Studio, on Running order. |
        | panic is on                 | The panic button is on, so the show waits. Undo it first.                |

  Rule: For real

    @by-hand @to-build @show/show-keys-in-a-real-game @show/question-comes-in-front-of-a-game
    Scenario: The keys, a deck button and a question in a real game
      Given a game covers my whole screen, and the show is running
      When I press Next on my keyboard, then on a Stream Deck or Loupedeck
      Then the show moves on one part each time
      And the game stays in front
      When I press my hotkey "Start or end the show"
      Then the dashboard comes to the front with the question
