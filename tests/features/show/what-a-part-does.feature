Feature: What a part does when it starts

  Background:
    Given my show "Friday" has the parts:
      | part          |
      | Starting soon |
      | Chat          |
      | Gameplay      |
      | Ending        |

  Rule: Giving it something to do

    @screen @52/part-page @show/part-that-does-nothing-yet @show/last-part-waits-for-end-show
    Scenario: A new part does nothing yet, and what I give it is saved by itself
      When I open the part "Chat"
      Then the page says "It does nothing yet"
      And I can't press "Try this part"
      And I can't turn on "Move on by itself when the time is up", as "To Gameplay. Give it a length first."
      When I fill in the part "Chat" with:
        | what                                  | is            |
        | Scene                                 | Just Chatting |
        | Message                               | Hello!        |
        | Title                                 | Catching up   |
        | Category                              | Just Chatting |
        | Planned length, in minutes            | 20            |
        | Move on by itself when the time is up | on            |
      And I go to another page and come back
      Then the part "Chat" has:
        | what                                  | is            |
        | Scene                                 | Just Chatting |
        | Message                               | Hello!        |
        | Title                                 | Catching up   |
        | Category                              | Just Chatting |
        | Planned length, in minutes            | 20 minutes    |
        | Move on by itself when the time is up | on            |
      And the page has no "Save"
      When I open the part "Ending"
      Then I can't turn on "Move on by itself when the time is up", as "This is the last part: it waits for End show."

    @screen @52/what-parts-do @show/usual-things-offered-once
    Scenario: Add something lists what a part can do, and what most parts do once is offered once
      Given I have the part "Chat" open
      When I open "Add something"
      Then I can choose these for "Add something":
        | choice                                |
        | Switch scene                          |
        | Music                                 |
        | Send a message in chat                |
        | Title and category                    |
        | Show or hide something on the overlay |
        | Play an animation                     |
        | Run a command or a rule               |
        | Wait a moment                         |
        | Something else in OBS                 |
        | Something else on Twitch              |
        | Everything a rule can do…             |
      And each of these opens a list of more:
        | choice                    |
        | Something else in OBS     |
        | Something else on Twitch  |
        | Everything a rule can do… |
      When I choose each of the first eight for "Add something" in turn
      Then each has its settings under its own line
      When I open "Add something"
      Then I can choose these for "Add something":
        | choice                                |
        | Show or hide something on the overlay |
        | Play an animation                     |
        | Run a command or a rule               |
        | Wait a moment                         |
        | Something else in OBS                 |
        | Something else on Twitch              |
        | Everything a rule can do…             |

    @screen @show/list-opens-from-the-keyboard
    Scenario: A list opens from the keyboard
      Given OBS has the scenes:
        | scene         |
        | Starting soon |
        | Gameplay      |
      And I have the part "Chat" open
      When I choose "Switch scene" for "Add something"
      And I go to "Scene" with the keyboard
      And I press the key "Alt + Down"
      Then "Scene" opens

    @screen @show/undo-something-taken-out
    Scenario: Undo puts something I took out back in its place
      Given the part "Chat" does:
        | what                   | is     |
        | Switch scene           | Chat   |
        | Send a message in chat | Hello! |
        | Play an animation      | Wave   |
      And I have the part "Chat" open
      When I press "Take it out" on "Send a message in chat"
      Then the part "Chat" does:
        | what              | is   |
        | Switch scene      | Chat |
        | Play an animation | Wave |
      When I press "Undo"
      Then the part "Chat" does:
        | what                   | is     |
        | Switch scene           | Chat   |
        | Send a message in chat | Hello! |
        | Play an animation      | Wave   |
      When I go to 'the handle of Play "Wave"' with the keyboard
      And I press the key "Up"
      Then the part "Chat" does:
        | what                   | is     |
        | Switch scene           | Chat   |
        | Play an animation      | Wave   |
        | Send a message in chat | Hello! |

    @screen @show/undo-several-taken-out
    Scenario: Undo for two things puts each back in its place
      Given the part "Chat" does:
        | what                   | is     |
        | Switch scene           | Chat   |
        | Send a message in chat | Hello! |
        | Play an animation      | Wave   |
      And I have the part "Chat" open
      When I press "Take it out" on "Send a message in chat"
      And I press "Take it out" on 'Play "Wave"'
      And I press "Undo" on "Send a message in chat taken out"
      And I press "Undo" on 'Play "Wave" taken out'
      Then the part "Chat" does:
        | what                   | is     |
        | Switch scene           | Chat   |
        | Send a message in chat | Hello! |
        | Play an animation      | Wave   |

  Rule: How long it is

    @screen @show/planned-length-limits
    Scenario Outline: A planned length is a whole number of minutes, up to a day
      Given I have the part "Chat" open
      When I type "<typed>" in "Planned length, in minutes"
      Then the page says "Type a whole number from 1 to 1,440."

      Examples:
        | typed |
        | 0     |
        | 1441  |
        | 2.5   |

    @screen @show/length-typed-again-still-moves-on
    Scenario: From 1 minute to 24 hours, and a length I clear and type again still moves on by itself
      Given I have the part "Chat" open
      When I set "Planned length, in minutes" to "1"
      Then the part "Chat" is planned for "1 minute"
      When I set "Planned length, in minutes" to "1440"
      Then the part "Chat" is planned for "24 hours"
      When I turn on "Move on by itself when the time is up"
      And I clear "Planned length, in minutes"
      And 10 seconds pass
      And I set "Planned length, in minutes" to "30"
      Then the part "Chat" is planned for "30 minutes"
      And "Move on by itself when the time is up" is on

  Rule: Something I haven't finished

    @screen @show/unfinished-thing-waits-alone @show/unfinished-shown-in-the-list
    Scenario: What isn't finished says what is missing, and the rest is saved without it
      Given I have the part "Chat" open
      When I choose "Send a message in chat" for "Add something"
      Then the page says "Type the message to send."
      When I choose "Title and category" for "Add something"
      Then the page says "Type a title or a category, or take this out."
      When I type a title of 150 letters
      Then the page says "Twitch takes titles of up to 140 characters. This one has 150."
      When I rename the part "Chat" to "Chat time"
      And I press "Back"
      Then "Chat time" says "Not finished: Send a message in chat"
      And the part "Chat time" does nothing yet

    @screen @show/leave-anyway
    Scenario: Leaving with something unfinished asks first
      Given I have the part "Starting soon" open
      When I choose "Send a message in chat" for "Add something"
      And I open the Alerts page
      Then the question says "In Starting soon: Type the message to send."
      When I answer "Leave anyway"
      Then the Alerts page opens
      When I open the part "Starting soon"
      Then the part "Starting soon" does nothing yet
