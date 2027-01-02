Feature: Viewers play my sounds from chat

  Background:
    Given I am live
    And my overlay is open in OBS
    And I have these sounds:
      | name  | plays for | wait       | price |
      | #bonk | 2 seconds | 30 seconds | Free  |

  @core @82/typed-in-live-chat @sounds/chat-to-obs
  Scenario: A viewer plays a sound, and it can't be played again within its wait
    When Kettle_Kat says "#bonk lol" in chat
    Then the sound "#bonk" plays
    And viewers see "Kettle_Kat played #bonk"
    And Activity says "Kettle_Kat played #bonk"
    When 2 seconds pass
    Then Kettle_Kat's message is marked "played"
    When 8 seconds pass
    And Rookwood says "#bonk" in chat
    Then the sound "#bonk" doesn't play
    And Rookwood's message is marked "waiting, 20 s"
    And nothing is said in chat
    When 20 seconds pass
    And Rookwood says "#bonk" in chat
    Then the sound "#bonk" plays
    And nothing is said in chat

  @core @sounds/name-starts-the-message
  Scenario Outline: The sound's name has to start the message: "<message>"
    When Kettle_Kat says "<message>" in chat
    Then the sound "#bonk" <what>

    Examples:
      | message    | what         |
      | #BONK      | plays        |
      | #bonk!     | plays        |
      | nice #bonk | doesn't play |
      | #bonkers   | doesn't play |

  @core @sounds/waits-for-alerts
  Scenario: A sound waits its turn behind an alert
    Given Rookwood's follow alert is playing
    When Kettle_Kat says "#bonk" in chat
    Then the sound "#bonk" doesn't play
    And Kettle_Kat's message is marked "in the queue, 1st"
    When Rookwood's follow alert finishes
    Then the sound "#bonk" plays

  @core @sounds/sound-switched-off @sounds/only-while-live
  Scenario: Nothing plays while I have it switched off
    When I turn off the sound "#bonk"
    And Kettle_Kat says "#bonk" in chat
    Then the sound "#bonk" doesn't play
    And nothing is said in chat
    When I turn on the sound "#bonk"
    And I turn off "Sounds on"
    And Kettle_Kat says "#bonk" in chat
    Then the sound "#bonk" doesn't play
    And nothing is said in chat
    When I turn on "Sounds on"
    And my stream ends
    And Kettle_Kat says "#bonk" in chat
    Then the sound "#bonk" doesn't play
    When I turn off "Only while I'm live"
    And Kettle_Kat says "#bonk" in chat
    Then the sound "#bonk" plays

  @core @sounds/price-paid
  Scenario: A sound with a price takes a viewer's Coins, and nobody pays while viewer points are off
    Given the sound "#bonk" costs 50 Coins
    And chatting earns nothing
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 80  |
      | Rookwood   | 20  |
    When Kettle_Kat says "#bonk" in chat
    Then the sound "#bonk" plays
    And Kettle_Kat has 30 Coins
    When 30 seconds pass
    And Rookwood says "#bonk" in chat
    Then the sound "#bonk" doesn't play
    And ShowSteward says "@Rookwood #bonk costs 50 Coins and you have 20." in chat
    And Rookwood has 20 Coins
    When I turn off "Viewer points"
    And Rookwood says "#bonk" in chat
    Then the sound "#bonk" plays
    And Rookwood has 20 Coins

  @core @sounds/skipped-gives-nothing-back
  Scenario: Skipping a sound that is playing gives nothing back
    Given the sound "#bonk" costs 50 Coins
    And chatting earns nothing
    And Kettle_Kat has 80 Coins
    When Kettle_Kat says "#bonk" in chat
    And I skip what is playing
    Then viewers hear nothing
    And Kettle_Kat has 30 Coins

  @core @sounds/replay-is-free @sounds/test-in-obs @sounds/rehearsal-is-free
  Scenario: A replay, a test and a rehearsal are free and aren't counted
    Given I changed the sound "#bonk" to have:
      | what   | is       |
      | Price  | 50 Coins |
      | Volume | 40%      |
    And chatting earns nothing
    And Kettle_Kat has 80 Coins
    When Kettle_Kat says "#bonk" in chat
    And 2 seconds pass
    And I replay Kettle_Kat's sound alert
    Then the sound "#bonk" plays
    When 2 seconds pass
    And I test the sound "#bonk"
    Then viewers can hear "#bonk" at 40
    And viewers see "You played #bonk"
    When my stream ends
    And 30 seconds pass
    And I start a rehearsal
    And a pretend viewer says "#bonk" in chat
    Then the sound "#bonk" plays
    And the sound "#bonk" has:
      | what   | is     |
      | Played | 1 time |
    And Kettle_Kat has 30 Coins

  @core @sounds/music-goes-down @sounds/music-lower-while-reading
  Scenario Outline: The music is lowered while viewers hear "<message>"
    Given I have the command "!tts", with:
      | what       | is              |
      | Read aloud | What they typed |
    And music is playing
    And the music is at 50
    And "<setting>" is on
    When Kettle_Kat says "<message>" in chat
    Then the music is at 20
    When what viewers hear finishes
    Then the music is at 50

    Examples:
      | message                          | setting                             |
      | #bonk                            | Lower the music while a sound plays |
      | !tts hello to everybody watching | Lower the music while reading       |

  @core @sounds/small-alert-time
  Scenario Outline: The small alert for a sound of <plays for> seconds shows for <shows for>
    When I change the sound "#bonk" to have:
      | what      | is                  |
      | Plays for | <plays for> seconds |
    And Kettle_Kat says "#bonk" in chat
    And <before> seconds pass
    Then on stream, "Kettle_Kat played #bonk" is showing
    When 1 second passes
    Then on stream, "Kettle_Kat played #bonk" isn't showing

    Examples:
      | plays for | before | shows for |
      | 1         | 2      | 3         |
      | 5         | 4      | 5         |
      | 20        | 7      | 8         |

  @screen @82/sound-from-video @sounds/mute-alert-sounds
  Scenario: A video shows only in a Sounds widget, and "Mute alert sounds" mutes sounds too
    Given I have the sound "#goat", with:
      | what | is                |
      | File | goat.mp4, a video |
      | Wait | 0 seconds         |
    And the layout on air has a Sounds widget
    When Kettle_Kat says "#goat" in chat
    Then viewers see "goat.mp4"
    And viewers can hear "#goat"
    When what viewers hear finishes
    And the layout on air has no Sounds widget
    And Kettle_Kat says "#goat" in chat
    Then viewers can hear "#goat"
    And viewers don't see "goat.mp4"
    When what viewers hear finishes
    And I press "Mute alert sounds"
    And Kettle_Kat says "#bonk" in chat
    Then viewers hear nothing
    And viewers see "Kettle_Kat played #bonk"

  @screen @sounds/marks-in-chat-panel
  Scenario: My chat panel says what became of each sound
    Given these sounds were asked for in chat:
      | who        | says  | became                      |
      | Kettle_Kat | #bonk | Played                      |
      | Rookwood   | #goat | 1st in the queue            |
      | SubSam     | #bonk | 20 seconds of its wait left |
      | VipVera    | #horn | The queue was full          |
    When I open the dashboard
    Then Kettle_Kat's message says "played"
    And Rookwood's message says "in the queue, 1st"
    And SubSam's message says "waiting, 20 s"
    And VipVera's message says "turned away, queue full"

  @screen @82/test-menu-sound
  Scenario: The Test menu plays the sound viewers play the most
    Given I have these sounds:
      | name     | played  |
      | #creeper | 5 times |
      | #airhorn | 2 times |
    When I open the dashboard
    And I choose "A sound" in the menu of "Test"
    Then the sound "#creeper" plays
    And viewers see "You played #creeper"

  @by-hand @sounds/real-viewer-plays @sounds/real-reward @sounds/video-looks-right @to-build
  Scenario: A friend plays sounds on my real stream
    Given I am live on my real channel, with a reward for "#airhorn"
    And a video of my own is a sound, and a Sounds widget is on air
    When my friend types "#bonk" in my chat, and redeems the reward with their own points
    Then my friend hears both on the stream
    And Twitch shows the redemption as done
    When I press "Test in OBS" on my video
    Then it runs smoothly in OBS, in step with its sound, at the volume I chose
