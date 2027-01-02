Feature: The pretend audience of a rehearsal

  Rule: Chat

    @core @62/pretend-chat-and-commands @62/typing-stays-here @show/my-own-command-in-a-rehearsal
    Scenario: Pretend people and I use my commands, and nothing goes to Twitch
      Given I have the command "!discord", with:
        | what  | is       |
        | Reply | Join us! |
      And I started a rehearsal
      When a pretend viewer says "!discord" in chat
      Then the Chat panel says "Join us!" 1 time
      When I say "!discord" in chat
      Then the Chat panel says "Join us!" 2 times
      When I say "hi all" in chat
      Then Activity says 'Not sent while rehearsing: a chat message: "hi all"'
      And nothing is sent to Twitch

    @screen @show/chat-panel-says-pretend @show/clicking-a-pretend-name @show/my-message-says-not-sent @show/pretend-things-say-test @show/rehearsal-bar-by-keyboard
    Scenario: The dashboard shows what is pretend, and what wasn't sent
      Given I started a rehearsal
      And I am on the dashboard
      When "pretend_penny" and "madeup_max" chat
      Then the Chat panel says "Pretend"
      And each of the two has a colour of their own
      When I press the name "pretend_penny" in the Chat panel
      Then the page says "A pretend viewer: what you pick here happens in ShowSteward only. Nothing is sent to Twitch."
      And the page says "Try a message. It stays here"
      When I press the key "Escape"
      And I send "hi all" from the Chat panel
      Then "hi all" says "not sent"
      When I go to "Follow" with the keyboard
      And I press the key "Enter"
      Then ShowSteward is asked for 1 pretend follow
      When all the alerts have played
      Then its line in Activity says "Test"

  Rule: How busy it is

    @core @62/busyness-and-buttons
    Scenario Outline: The audience is as busy as I choose
      Given I started a rehearsal
      When I press "<how busy>" in the Rehearsal bar
      And 10 minutes pass
      Then the pretend audience has done these:
        | chat   | follows   | subs   | gifts   | donations   | raids   |
        | <chat> | <follows> | <subs> | <gifts> | <donations> | <raids> |

      Examples:
        | how busy | chat | follows | subs | gifts | donations | raids |
        | Quiet    | yes  | any     | none | none  | none      | none  |
        | Normal   | yes  | yes     | any  | none  | none      | 1     |
        | Busy     | yes  | yes     | yes  | any   | any       | 1     |
        | Stop     | none | none    | none | none  | none      | none  |

    # What comes is by chance, so it is counted over 30 minutes, with chance set the same in each run.
    @core @show/how-often-pretend-people-chat
    Scenario Outline: Busier means more lines of chat
      Given I started a rehearsal
      When I press "<how busy>" in the Rehearsal bar
      And 30 minutes pass
      Then a line of chat came every <n> seconds on average, give or take a fifth

      Examples:
        | how busy | n  |
        | Quiet    | 45 |
        | Normal   | 15 |
        | Busy     | 3  |

    @core @show/make-it-happen-now
    Scenario Outline: Each button makes one thing happen, as if it were real
      Given I started a rehearsal
      When I press "Stop" in the Rehearsal bar
      And I press "<button>" in the Rehearsal bar
      Then a pretend viewer's <alert> alert plays
      And the newest line in Activity is a pretend <what>

      Examples:
        | button      | alert    | what           |
        | Follow      | follow   | follow         |
        | Sub         | sub      | sub            |
        | 5 gift subs | gift     | gift of 5 subs |
        | Donation    | donation | donation       |
        | Raid        | raid     | raid           |

    @core @show/busy-chat-button
    Scenario: Busy chat sends 24 lines, one after another
      Given I started a rehearsal
      When I press "Stop" in the Rehearsal bar
      And I press "Busy chat" in the Rehearsal bar
      Then 24 lines arrive in chat, one after another

    @core @show/rehearsal-ad-break @show/ad-break-ends-with-the-rehearsal
    Scenario: An ad break does what I set for a real one, and ends with the rehearsal
      Given while ads play, OBS goes to the scene "Ads"
      And I started a rehearsal
      And the scene on air is "Chat"
      When I press "An ad break" in the Rehearsal bar
      Then the scene on air is "Ads"
      And nothing is sent to Twitch
      When 60 seconds pass
      Then the scene on air is "Chat"
      When I press "An ad break" in the Rehearsal bar
      And 10 seconds pass
      And I end the rehearsal
      Then the scene on air is "Chat"
      And no ad break is on

  Rule: Nothing leaves this PC

    @core @62/twitch-and-discord-listed
    Scenario: What would go to Twitch or Discord is only listed
      Given Discord is connected
      And I have the rule "Everything", with:
        | what | is                                   |
        | Step | Shout out a channel: "OtherStreamer" |
        | Step | Start a poll: "Which map?"           |
        | Step | Set the stream title: "Practice"     |
        | Step | Add a stream marker                  |
        | Step | Post to Discord: "We are live!"      |
      And I started a rehearsal
      When the rule "Everything" runs
      Then the rehearsal lists what it didn't send:
        | what                             |
        | shout out a channel              |
        | start a poll: "Which map?"       |
        | set the stream title: "Practice" |
        | add a stream marker              |
        | post to Discord: "We are live!"  |
      And Activity says 'Not sent while rehearsing: post to Discord: "We are live!"'
      And nothing is sent to Twitch
      And nothing is sent to Discord

    @core @show/pretend-thanks-stay-here
    Scenario: What a pretend follow set going never speaks in my real chat, not even after the rehearsal
      Given I have the rule "Thanks", with:
        | what    | is                                   |
        | Trigger | Somebody follows                     |
        | Step    | Wait 2 seconds                       |
        | Step    | Send a chat message: "Thanks {user}!" |
      And I started a rehearsal
      When I press "Stop" in the Rehearsal bar
      And I press "Follow" in the Rehearsal bar
      And I end the rehearsal
      And 5 seconds pass
      Then nothing is said in chat
      When Kettle_Kat follows me
      And 2 seconds pass
      Then ShowSteward says "Thanks Kettle_Kat!" in chat

  Rule: The Rehearsal bar

    @screen @62/stripe-keeps-board-width
    Scenario: One row on a wide screen without taking room from my panels, and icons with names in a narrow window
      Given the dashboard is 1920 by 1080
      And my panels are as wide as I like them
      When I start a rehearsal
      Then every panel is as wide as I made it
      And the Rehearsal bar has, in one row:
        | buttons                                                                                                 |
        | Quiet, Normal, Busy, Stop, Follow, Sub, 5 gift subs, Donation, Raid, Busy chat, Mic silent, An ad break |
      And I can press "End rehearsal"
      When the dashboard is as small as it goes
      And "Text size" is set to "125%" in another window
      Then the buttons of the Rehearsal bar are icons
      And each icon says its name when I point at it
      When I open the Studio
      Then the Rehearsal bar in the Studio has only "End rehearsal"
