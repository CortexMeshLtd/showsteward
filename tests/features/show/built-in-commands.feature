Feature: The commands that come with ShowSteward

  Rule: Commands lists them, and each can be changed

    @screen @9f/built-in-commands-list @9f/clip-settings-kept @9f/title-other-names
    Scenario: The built-in commands as they come, and changing !clip and !title
      Given I have just installed ShowSteward
      When I open the Commands page
      Then the built-in commands are:
        | command                 | switched | who can use it | cooldown   |
        | !title (also !settitle) | on       | Mods           | 10 s       |
        | !game (also !category)  | on       | Mods           | 10 s       |
        | !clip                   | on       | Subs           | 1 min      |
        | !marker                 | on       | Mods           | None       |
        | !song                   | on       | Everyone       | 10 s       |
        | !permit                 | on       | Mods           | None       |
        | !schedule               | on       | Everyone       | 10 s       |
        | !watchtime              | off      | Everyone       | 2 min each |
        | !firstseen              | off      | Everyone       | 2 min each |
        | !messages               | off      | Everyone       | 2 min each |
      When I press "Edit" on "!clip"
      And I choose "VIPs" for "Who can use it"
      And I set "Cooldown" to "2 min"
      And I turn on "Also add a stream marker"
      And I press "Back"
      Then the command "!clip" has:
        | what           | is    |
        | Who can use it | VIPs  |
        | Cooldown       | 2 min |
      When I press "Edit" on "!title"
      And I press "Remove !settitle"
      And I press "Add" on "Also works as"
      And I type "!t" in "Another name for !title"
      And I press the key "Enter"
      And I choose "VIPs and mods" for "Who can change it"
      And I press "Back"
      Then the command "!title" has:
        | what           | is            |
        | Also works as  | !t            |
        | Who can use it | VIPs and mods |

    @screen @show/built-in-list-place
    Scenario: The built-in commands sit where there is room, and the arrow keys go through them
      Given the Studio is 1366 by 768
      When I open the Commands page
      Then "Built in" is below "Yours"
      When the Studio is 3840 by 2160
      Then "Built in" is right of "Yours"
      When I press "Edit" on "!title"
      Then the key "Right" goes through, in this order:
        | tab       |
        | !game     |
        | !clip     |
        | !marker   |
        | !song     |
        | !permit   |
        | !schedule |

    @screen @show/clip-name-question
    Scenario Outline: Commands asks which of the two should answer
      Given I have the command "!clip"
      When I open the Commands page
      Then the page says "Two commands answer to !clip"
      And the page says "Your command !clip and the built-in !clip share a name. Which one should answer to !clip? Until you choose, yours does."
      When I press "<button>"
      Then I am told "<words>"
      And the page doesn't say "Two commands answer to !clip"

      Examples:
        | button            | words                                   |
        | Keep the built-in | The built-in !clip now answers to !clip |
        | Keep mine         | Your command now answers to !clip       |

    @core @9f/own-clip-command
    Scenario Outline: When my own command has the same name, the one I choose answers
      Given I am live
      And I have the command "!clip", with:
        | what          | is                |
        | Reply in chat | No clips tonight  |
      When I choose "<whose>" for "!clip"
      Then the command "<off>" is off
      When SubSam says "!clip" in chat
      Then ShowSteward's answer in chat begins "<answer>"

      Examples:
        | whose        | off            | answer             |
        | the built-in | my own !clip   | Clipped by SubSam: |
        | mine         | built-in !clip | No clips tonight   |

    @core @show/clip-settings-after-restart
    Scenario: What I changed on !clip and !title is kept, and only the names they have now work
      Given I changed the command "!clip" to have:
        | what                     | is     |
        | Who can use it           | VIPs   |
        | Cooldown                 | 2 min  |
        | Also add a stream marker | on     |
      And I changed the command "!title" to have:
        | what          | is |
        | Also works as | !t |
      And my title is "Nether tonight!"
      When ShowSteward restarts
      Then the command "!clip" has:
        | what                     | is     |
        | Who can use it           | VIPs   |
        | Cooldown                 | 2 min  |
        | Also add a stream marker | on     |
      When ModMina says "!t Boss fight" in chat
      Then my title is "Boss fight"
      When 10 seconds pass
      And ModMina says "!settitle Bedtime" in chat
      Then my title is "Boss fight"

  Rule: Mods can change my title and category from chat

    @core @9f/live-title-from-chat
    Scenario: Mods change my title, one at a time, and viewers can't
      Given I am live
      When ModMina says "!title Nether tonight!" in chat
      Then my title is "Nether tonight!"
      And ShowSteward says "Title changed to: Nether tonight!" in chat
      When 5 seconds pass
      And ModOtto says "!title Bedtime" in chat
      Then my title is "Nether tonight!"
      And nothing is said in chat
      When 10 seconds pass
      And Kettle_Kat says "!title lol" in chat
      Then my title is "Nether tonight!"
      And nothing is said in chat
      When ModOtto says "!title Boss fight" in chat
      Then my title is "Boss fight"

    @core @show/anyone-may-ask-the-title
    Scenario: Anybody may ask what the title is, and Twitch takes one of up to 140 characters
      Given I am live
      And my title is "Nether tonight!"
      When Kettle_Kat says "!title" in chat
      Then ShowSteward says "Nether tonight!" in chat
      When Kettle_Kat says "!title" in chat 2 times
      Then nothing is said in chat
      When 10 seconds pass
      And Kettle_Kat says "!title" in chat
      Then ShowSteward says "Nether tonight!" in chat
      When ModMina says "!title" in chat, with a title of 141 characters
      Then my title is "Nether tonight!"
      And ShowSteward's answer in chat begins "That title is longer than Twitch allows (140 characters)."
      When 10 seconds pass
      And ModMina says "!title" in chat, with a title of 140 characters
      Then my title is 140 characters long
      And ShowSteward's answer in chat begins "Title changed to:"

    @core @9f/live-game-from-chat
    Scenario Outline: A mod changes my category, typing mistakes and all
      Given my category is "Just Chatting"
      When ModMina says "<typed>" in chat
      Then my category is "<category>"
      And ShowSteward says in chat:
        | words   |
        | <reply> |

      Examples:
        | typed           | category      | reply                                                                                 |
        | !game Minecraft | Minecraft     | Category is now Minecraft                                                             |
        | !game minecrat  | Minecraft     | No exact match for "minecrat", so Twitch's closest is used. Category is now Minecraft |
        | !game zzzxq     | Just Chatting | Twitch has no category like "zzzxq". The category is still Just Chatting.             |

  Rule: Clips and markers from chat

    @core @9f/live-clip-from-chat
    Scenario: Subscribers make one clip a minute between them, with a marker if I like
      Given I am live
      And Rookwood is a subscriber
      When SubSam says "!clip" in chat
      Then ShowSteward's answer in chat begins "Clipped by SubSam: https://clips.twitch.tv/"
      And Twitch is sent:
        | what    | is                                                           |
        | Clip    |                                                              |
        | Message | Clipped by SubSam: https://clips.twitch.tv/CosyCreeperFalls1 |
      When Rookwood says "!clip" in chat
      And 59 seconds pass
      And Rookwood says "!clip" in chat
      Then nothing is said in chat
      When 2 seconds pass
      And Rookwood says "!clip" in chat
      Then ShowSteward's answer in chat begins "Clipped by Rookwood: https://clips.twitch.tv/"
      When I turn on "Also add a stream marker"
      And 1 minute passes
      And SubSam says "!clip" in chat
      Then Twitch is sent:
        | what   | is             |
        | Clip   |                |
        | Marker | Clip by SubSam |

    @core @9f/live-marker-from-chat
    Scenario: A mod marks a moment, and clips and markers wait for a live stream
      Given I have been live for 3 hours, 12 minutes and 7 seconds
      When ModMina says "!marker boss down" in chat
      Then Twitch is sent:
        | what     | is                         |
        | Marker   | boss down                  |
        | Message  | Marker added at 3:12:07    |
        | Reply to | ModMina: !marker boss down |
      When my stream ends
      And SubSam says "!clip" in chat
      Then ShowSteward says "Clips work only while the stream is live." in chat
      When ModMina says "!marker boss down" in chat
      Then ShowSteward says "Stream markers work only while the stream is live." in chat

    @by-hand @to-build @show/real-title-clip-and-marker
    Scenario: A mod changes and marks my real stream from chat
      Given I am live, with a moderator in my chat
      When the moderator types "!title Test" and "!game minecrat"
      Then my channel page on Twitch shows "Test" and Minecraft
      When the moderator types "!clip" and "!marker boss down"
      Then the clip is in my Twitch clips
      And the marker is in Twitch's Highlighter with the note "boss down"
