Feature: Sending my viewers on a raid

  Rule: Starting it

    @screen @63/raid-asks-first @63/live-countdown
    Scenario: Raid asks first, counts down, and can be cancelled
      Given I am live
      And 128 people are watching
      And these channels are live:
        | channel         | category  | I follow |
        | BlockByBlockBea | Minecraft | yes      |
        | Rowan           | Art       | yes      |
      When I press "Raid"
      And I press "Raid" on "BlockByBlockBea"
      Then I am asked "Raid BlockByBlockBea?"
      And the page says "Your 128 viewers will be sent to their channel after Twitch's countdown (up to 90 seconds). You can cancel during the countdown."
      When I answer "Cancel"
      Then ShowSteward isn't asked to do anything
      When I press "Raid" on "BlockByBlockBea"
      And I answer "Start raid"
      Then the page says "1:30"
      And "twitch.tv/blockbyblockbea" opens in my browser
      And I can't press "Raid" on "Rowan", as "A raid is already counting down. Cancel it first."
      When I press "Cancel raid"
      Then I am told "Raid cancelled"
      And the page has no "Cancel raid"

    @screen @63/raid-button-shows-countdown @63/countdown-runs-out @63/raid-from-elsewhere
    Scenario: The Raid button counts down, also when my AI assistant started it, and then waits for Twitch
      Given my assistant started a raid on "BlockByBlockBea"
      And the raid on "BlockByBlockBea" has 81 seconds left
      When I open the dashboard
      Then the Chat panel says "Raiding BlockByBlockBea 1:21"
      And "Raiding BlockByBlockBea 1:21" is pink
      When I press "Raiding BlockByBlockBea 1:21"
      Then the page says "1:21"
      And I can press "Cancel raid"
      And I can press "Open their channel"
      When I press "Raid now on Twitch"
      Then "my own chat on Twitch" opens in my browser
      When 81 seconds pass
      Then the page says "Raiding BlockByBlockBea now"
      When my raid on "BlockByBlockBea" goes with 128 viewers
      Then the page doesn't say "Raiding BlockByBlockBea now"

    @core @63/cancel-raid
    Scenario: A raid waits 90 seconds on Twitch, a restart carries it on, and Cancel sends nobody
      Given I am live
      When I start a raid on "BlockByBlockBea"
      Then Twitch is sent:
        | what | is              |
        | Raid | BlockByBlockBea |
      And the raid on "BlockByBlockBea" has 90 seconds left
      When 30 seconds pass
      And I close ShowSteward
      And 10 seconds pass
      And I start ShowSteward
      Then the raid on "BlockByBlockBea" has 50 seconds left
      When I press "Cancel raid"
      Then Twitch is sent:
        | what        | is              |
        | Cancel raid | BlockByBlockBea |
      And no raid is counting down
      And the list "Raids you sent" has:
        | channel         | how it ended |
        | BlockByBlockBea | cancelled    |

  Rule: How it ends

    @core @63/raid-now
    Scenario: The countdown ends as soon as the raid went, which is listed and no alert
      Given I am live
      And the raid on "BlockByBlockBea" has 60 seconds left
      When my raid on "BlockByBlockBea" goes with 128 viewers
      Then no raid is counting down
      And nothing shows on stream
      And Activity says "You raided BlockByBlockBea with 128 viewers"
      And the list "Raids you sent" has:
        | channel         | how it ended |
        | BlockByBlockBea | 128 viewers  |
      When ShowSteward restarts
      Then the list "Raids you sent" has:
        | channel         | how it ended |
        | BlockByBlockBea | 128 viewers  |

    @core @show/raid-with-no-word-from-twitch
    Scenario: With no word from Twitch a raid is listed as unknown, until a late word fills it in
      Given I am live
      And the raid on "BlockByBlockBea" has 1 second left
      When 1 second passes
      And 15 seconds pass
      Then no raid is counting down
      And the list "Raids you sent" has:
        | channel         | how it ended        |
        | BlockByBlockBea | no word from Twitch |
      When 5 minutes pass
      And my raid on "BlockByBlockBea" goes with 128 viewers
      Then the list "Raids you sent" has:
        | channel         | how it ended |
        | BlockByBlockBea | 128 viewers  |

    @by-hand @to-build @show/real-raids
    Scenario: Real channels to raid, and real raids
      Given I am live, with channels I follow live too, and a friend's among them
      When I open the raid drawer beside Twitch's own list of who is live
      Then "Following" has the same channels
      And a channel I know isn't live is in no list
      When I start a raid on my friend and cancel it
      Then nobody was sent, and it is gone from Twitch too
      When I start it again and press "Raid now on Twitch" and Twitch's own button
      Then my viewers are on my friend's channel at once

  Rule: When it can't

    @screen @63/not-live-or-allowed
    Scenario: While I am not live I can only plan one, and without permission I am asked for it
      Given I am not live
      And Twitch has not let ShowSteward "Raids"
      And my category is "Minecraft"
      And these channels are live:
        | channel         | category  | I follow |
        | BlockByBlockBea | Minecraft | no       |
      When I press "Raid"
      Then the page says "You are not live"
      And the page says "Twitch did not list the channels you follow"
      And I can't press "Raid" on "BlockByBlockBea", as "Twitch only lets you raid while you are live."
      When my stream starts
      And I press "Raid" on "BlockByBlockBea"
      And I answer "Start raid"
      Then the page says "ShowSteward needs permission to raid"
      And I can press "Ask Twitch"
      When I press "Not now"
      Then ShowSteward isn't asked to do anything

    @screen @show/raid-did-not-start
    Scenario: A raid that was refused says whose it was, and why
      Given I am live
      And Twitch refuses, as "BlockByBlockBea does not accept raids from your channel."
      And these channels are live:
        | channel         | category  | I follow |
        | BlockByBlockBea | Minecraft | yes      |
      When I press "Raid"
      And I press "Raid" on "BlockByBlockBea"
      And I answer "Start raid"
      Then I am told "The raid on BlockByBlockBea did not start"
      And I am told "BlockByBlockBea does not accept raids from your channel."
      And nothing opens in my browser

    @screen @show/raid-not-cancelled
    Scenario: When a raid can't be cancelled I am told, and it goes on
      Given I am live
      And the raid on "BlockByBlockBea" has 60 seconds left
      And Twitch refuses to "cancel the raid"
      When I open the dashboard
      And I press "Raiding BlockByBlockBea 1:00"
      And I press "Cancel raid"
      Then I am told "The raid was not cancelled"
      And I can press "Cancel raid"

    @core @show/raid-refused
    Scenario Outline: When Twitch refuses a raid, I am told why
      Given I am live
      And Twitch refuses, as "<reason>"
      When I start a raid on "BlockByBlockBea"
      Then I am told "<why>"
      And no raid is counting down

      Examples:
        | reason                                        | why                                                                          |
        | more than 10 raids were asked for in 10 minutes | Twitch allows 10 raid requests every 10 minutes. Try again in a few minutes. |
        | that channel takes no raids from you          | BlockByBlockBea does not accept raids from your channel.                     |

    @core @show/no-raid-in-a-rehearsal
    Scenario: A rehearsal never raids anybody
      Given I started a rehearsal
      When I start a raid on "BlockByBlockBea"
      Then I am told "A rehearsal is running, and nothing goes to Twitch during one. Raid after it ends."
      And nothing is sent to Twitch

  Rule: Raids started somewhere else



    @core @show/raid-by-my-assistant
    Scenario: Raids from my assistant and from Twitch's own chat are mine too
      Given I am live
      And my assistant is connected, and may:
        | permission |
        | Moderate   |
      And "Ask me first" is off
      When my assistant asks to "Raid BlockByBlockBea"
      Then Twitch is sent:
        | what | is              |
        | Raid | BlockByBlockBea |
      And the raid on "BlockByBlockBea" has 90 seconds left
      When my raid on "BlockByBlockBea" goes with 128 viewers
      And I type "/raid Rowan" in Twitch's own chat
      Then no raid is counting down
      When my raid on "Rowan" goes with 90 viewers
      Then the list "Raids you sent" has:
        | channel         | how it ended |
        | Rowan           | 90 viewers   |
        | BlockByBlockBea | 128 viewers  |
