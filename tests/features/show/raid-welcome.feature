Feature: Welcoming the people who raid me

  Background:
    Given I am live
    And in my chat, "Followers-only" is set to "10 minutes"

  Rule: Nothing happens by itself

    @core @57/real-raid-gets-button @show/button-goes-after-10-minutes @show/welcome-button-after-a-restart
    Scenario: A raid gets a button for 10 minutes, a restart in between or not, and nothing else happens
      When I press "Welcome the last raid" on my deck
      Then I am told "No raid is waiting to be welcomed."
      When OtherStreamer raids me with 42 viewers
      Then OtherStreamer's raid alert plays
      And Activity has:
        | line                                 | button       |
        | OtherStreamer raided with 42 viewers | Welcome them |
      And nothing is said in chat
      And nothing is sent to Twitch
      And in my chat, "Followers-only" is set to "10 minutes"
      When 2 minutes pass
      And ShowSteward restarts
      Then OtherStreamer's raid can be welcomed
      When 7 minutes pass
      Then OtherStreamer's raid can be welcomed
      When 1 minute passes
      Then no raid can be welcomed

    @core @57/banned-or-small-raid @show/raid-of-exactly-enough
    Scenario: A raid that is too small, a banned raider and a test get no button
      Given "Raids of at least" is set to "5"
      When ShowSteward restarts
      And OtherStreamer raids me with 4 viewers
      Then no raid can be welcomed
      When Rookwood raids me with 5 viewers
      Then Rookwood's raid can be welcomed
      When I ban Rookwood
      Then no raid can be welcomed
      When I send a test raid
      Then no raid can be welcomed

  Rule: The question

    @screen @57/keyboard-and-screen-reader @show/welcome-question-shows-all-three @show/nothing-ticked @show/chat-is-open-already
    Scenario: By keyboard alone, the question shows what would be done, and Escape does nothing
      Given OtherStreamer was playing "Minecraft"
      And OtherStreamer raided me with 42 viewers
      When I open the dashboard
      And I go to "Welcome them" with the keyboard
      And I press the key "Enter"
      Then I am asked "Welcome OtherStreamer"
      And these are ticked:
        | what                             |
        | Shout them out                   |
        | Say hello in chat                |
        | Let everyone chat for 10 minutes |
      And the page says:
        | words                                                                    |
        | Welcome raiders! Go and follow OtherStreamer, who was playing Minecraft. |
        | Followers-only is on now                                                 |
      When I untick all three with the key "Space"
      Then I can't press "Welcome them", as "Tick at least one thing to do"
      When I press the key "Escape"
      Then "Welcome OtherStreamer" closes
      And ShowSteward isn't asked to do anything
      And the keyboard is on "Welcome them"
      When I turn off "Followers-only" in my chat
      And I press "Welcome them" on OtherStreamer's line
      Then I can't turn on "Let everyone chat", as "Everyone can chat already"

    @core @57/only-what-is-ticked @show/untick-counts-once
    Scenario: Only what I tick is done, and what I untick counts for this raid only
      Given OtherStreamer raided me with 42 viewers
      When I welcome OtherStreamer, without "Shout them out"
      Then ShowSteward has said hello to OtherStreamer 1 time
      And in my chat, "Followers-only" is off
      And ShowSteward has shouted out OtherStreamer 0 times
      And no raid can be welcomed
      When Rookwood raids me with 10 viewers
      And I welcome Rookwood
      Then ShowSteward has shouted out Rookwood 1 time

  Rule: Once each

    @core @57/pressed-twice-welcomes-once
    Scenario Outline: However often I press, it is done once
      Given OtherStreamer raided me with 42 viewers
      When <I press>
      And <I press again>
      Then ShowSteward has said hello to OtherStreamer 1 time
      And ShowSteward has shouted out OtherStreamer 1 time

      Examples:
        | I press                                    | I press again                              |
        | I welcome OtherStreamer                    | I welcome OtherStreamer                    |
        | I welcome OtherStreamer                    | I press the hotkey "Welcome the last raid" |
        | I press the hotkey "Welcome the last raid" | I press the hotkey "Welcome the last raid" |

    @core @57/deck-and-rule-action @show/no-older-raid-instead
    Scenario Outline: Welcome the last raid does what is ticked in the Studio, and never an older raid instead
      Given I have the rule "Say hi", with:
        | what | is                    |
        | Does | Welcome the last raid |
      And Rookwood raided me with 10 viewers
      And OtherStreamer raided me with 42 viewers
      When <I use it>
      Then ShowSteward has said hello to OtherStreamer 1 time
      And ShowSteward has shouted out OtherStreamer 1 time
      And in my chat, "Followers-only" is off
      When I press "Welcome the last raid" on my deck
      Then I am told "OtherStreamer has been welcomed already."
      And ShowSteward has said hello to Rookwood 0 times
      And Rookwood's raid can be welcomed

      Examples:
        | I use it                                   |
        | I press the hotkey "Welcome the last raid" |
        | I press "Welcome the last raid" on my deck |
        | the rule "Say hi" runs                     |

  Rule: Panic

    @core @57/panic-blocks-welcome @show/welcome-hotkey-during-panic @show/welcome-after-the-panic
    Scenario: While Panic is on nobody is welcomed, and after it they can be
      Given I turned off "Followers-only" in my chat
      And OtherStreamer raided me with 42 viewers
      And panic is on
      When I welcome OtherStreamer
      Then I am told "The panic button is on. Welcome them after Undo."
      When I press "Welcome the last raid" on my deck
      Then I am told "The panic button is on. Welcome them after Undo."
      When I press the hotkey "Welcome the last raid"
      Then nothing is said in chat
      And nothing is sent to Twitch
      And OtherStreamer's raid can be welcomed
      When I undo panic
      Then in my chat, "Followers-only" is off
      When I welcome OtherStreamer
      Then ShowSteward has said hello to OtherStreamer 1 time

  Rule: For real

    @by-hand @to-build @show/welcome-a-real-raid @show/real-shoutout-limit @show/screen-reader-on-a-welcome
    Scenario: A real raid from a second channel, with a screen reader on
      Given a screen reader is on, and I shouted out a friend on Twitch by hand
      When my second channel raids me on Twitch
      Then only its alert plays
      When I press "Welcome them", and "Welcome them" in the question
      Then each tick was read with its line, and each line of "Welcoming" is read as it changes, but not every second of the countdown
      And the hello is in chat once, and followers-only is off
      When the countdown ends
      Then it says "Shouted out", and viewers see Twitch's Follow button
      And after its 10 minutes followers-only is back, with the same time it had
