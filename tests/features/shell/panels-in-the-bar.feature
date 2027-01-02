Feature: The panels behind the icons in the main window's bar

  Background:
    Given every icon is in the bar

  @screen @1b/counters-in-a-panel
  Scenario: Counting beside the dashboard
    Given I have these counters:
      | name   | value |
      | Deaths | 3     |
      | Wins   | 0     |
    And the Counters panel is on my dashboard
    When I press the "Counters" icon
    Then on each of these I can press:
      | on     | buttons                         |
      | Deaths | one fewer, the number, one more |
      | Wins   | the number, one more            |
    When I press "Add 1 to Deaths" on the "Counters" icon's panel
    Then both Counters panels say "Deaths: 4"
    When I press "Take 1 away from Deaths" on the "Counters" icon's panel
    Then both Counters panels say "Deaths: 3"
    When I press "Deaths: 3. Type a new count" on the "Counters" icon's panel
    And I type "12" in "Set Deaths to"
    And I press the key "Enter"
    Then both Counters panels say "Deaths: 12"
    When I press "Open counters"
    Then the Counters page opens

  @screen @1b/mixer-in-a-panel
  Scenario: The mixer beside the dashboard
    Given the mixer is on
    And the mixer has:
      | sound      | volume |
      | Microphone | 80     |
      | Game       | 60     |
      | Alerts     | 70     |
    When I press the "Mixer" icon
    Then the Mixer panel has these sounds:
      | sound  | volume for viewers | mute | level | under it |
      | Mic    | 80                 | yes  | yes   |          |
      | Game   | 60                 | yes  | yes   |          |
      | Alerts | 70                 | yes  | yes   | Effects  |
      | Music  | 50                 | yes  | yes   |          |
    And I can press:
      | button            |
      | Listen to the mix |
      | Open mixer        |

  @screen @shell/mixer-panel-without-mixer
  Scenario Outline: The mixer isn't working yet: <mixer>
    Given the mixer is "<mixer>"
    When I press the "Mixer" icon
    Then the Mixer panel says "<so>"
    And I can press "<button>"
    When I set "Alert sounds volume" to "40%"
    And I set "Effect sounds volume" to "30%"
    Then "Alert sounds volume" is set to "40%"
    And "Effect sounds volume" is set to "30%"

    Examples:
      | mixer                   | so                                | button     |
      | not set up              | The mixer is off.                 | Set it up  |
      | set up and switched off | The mixer is off.                 | Open it    |

    @mac
    Examples:
      | mixer                   | so                                | button     |
      | not possible, on a Mac  | The mixer is for Windows for now. | Open mixer |

  @screen @1b/chatters-in-a-panel
  Scenario: Who is in chat, and what I can do about somebody
    Given I am signed in to Twitch
    And these people are in my chat:
      | who        |
      | Kettle_Kat |
      | Rookwood   |
    And Kettle_Kat says "hello" in chat
    When I press the "Chatters" icon
    And I type "kettle" in "Find someone"
    Then the list has:
      | who        |
      | Kettle_Kat |
    When I press "More for Kettle_Kat"
    Then the menu has:
      | choice          |
      | View profile    |
      | Write a note    |
      | Shoutout        |
      | Timeout         |
      | Warn…           |
      | Ban…            |
      | Make VIP        |
      | Make moderator… |
    When I choose "Timeout"
    Then the menu has:
      | choice     |
      | 1 minute   |
      | 10 minutes |
      | 1 hour     |
    When I press the key "Esc"
    And I choose "View profile" in the menu of "Kettle_Kat"
    Then Kettle_Kat's card opens
    And the "Chatters" icon's panel closes

  @screen @shell/ban-asks-over-the-list
  Scenario: A ban from the list asks first
    Given I am signed in to Twitch
    And Kettle_Kat is in my chat
    When I press the "Chatters" icon
    And I choose "Ban…" in the menu of "Kettle_Kat"
    Then I am asked "Ban Kettle_Kat?"
    When I press the key "Esc"
    Then ShowSteward isn't asked to do anything
    And the "Chatters" icon's panel is open
    When I choose "Ban…" in the menu of "Kettle_Kat"
    And I answer "Ban"
    Then ShowSteward is asked to "Ban", with:
      | what | is         |
      | Who  | Kettle_Kat |
    And the "Chatters" icon's panel is open

  @screen @1b/reward-requests-on-icon
  Scenario: Dealing with reward requests until nobody waits
    Given these are waiting in Reward requests:
      | who        | reward  |
      | Kettle_Kat | Hydrate |
      | Rookwood   | Hydrate |
    When I press the "Reward requests" icon
    Then the "Reward requests" icon says "Reward requests, 2 waiting"
    And the "Reward requests" icon shows "2"
    When I press "Done" on Kettle_Kat's line
    Then these are waiting in Reward requests:
      | who      | reward  |
      | Rookwood | Hydrate |
    And the "Reward requests" icon says "Reward requests, 1 waiting"
    When I press "Refund" on Rookwood's line
    Then nobody is waiting in Reward requests
    And the "Reward requests" icon says "Reward requests"
    And the "Reward requests" icon shows "no number"

  @screen @1b/stream-info-in-a-panel
  Scenario: My stream info beside the dashboard
    Given my title is "Cosy building"
    And my category is "Minecraft"
    And 42 people are watching
    And I have been live for 1 hour
    And the Stream info panel is on my dashboard
    When I press the "Stream info" icon
    Then the "Stream info" icon says "Stream info: Cosy building"
    And both Stream info panels say:
      | words         |
      | Cosy building |
      | Minecraft     |
      | 42            |
    And both Stream info panels say how long I've been live
    When I press "Edit" on the "Stream info" icon's panel
    Then "Stream info" opens
    And "Title" has the words "Cosy building"
    And "Category" has the words "Minecraft"

  @screen @1b/running-order-while-live
  Scenario: The running order in a rehearsal
    Given my show "Friday night" has the parts:
      | part     | planned    |
      | Welcome  | 5 minutes  |
      | Building | 60 minutes |
      | Goodbye  | 5 minutes  |
    And I started a rehearsal
    And the show is in the part "Building"
    When I press the "Running order" icon
    And 2 minutes pass
    Then the list "The parts of Friday night" has:
      | part     |
      | Welcome  |
      | Building |
      | Goodbye  |
    And "Building" says "58:00 left"
    And I can press:
      | button |
      | Next   |
      | Back   |
    When I end the rehearsal
    Then the "Running order" icon's panel closes
    And the "Running order" icon says "Running order. Wakes up when you go live"

  @screen @1b/giveaway-while-live
  Scenario: A giveaway in a rehearsal
    Given I have the giveaway "Friday draw", with:
      | what     | is        |
      | Prize    | A hoodie  |
      | Open for | 5 minutes |
    And I started a rehearsal
    When I press the "Giveaway" icon
    And I press "Run" on "Friday draw"
    And 1 minute passes
    Then the Giveaway panel says:
      | words                                                                            |
      | Pretend entrants: nothing is said in chat, no Coins move and Twitch isn't asked. |
      | A hoodie                                                                         |
      | Entered 24                                                                       |
      | Closes in 4:00                                                                   |
    And I can press:
      | button        |
      | Close entries |
    When I end the rehearsal
    Then the "Giveaway" icon's panel closes
    And the "Giveaway" icon says "Giveaway. Wakes up when you go live"

  @screen @shell/icons-that-wake-up
  Scenario Outline: <icon> waits until I am live, and closes with my stream
    Given I have the show "Friday night"
    And I am not live
    When I open the dashboard
    Then the "<icon>" icon says "<icon>. Wakes up when you go live"
    And the "<icon>" icon shows "grey"
    And I can't press the "<icon>" icon
    When my stream starts
    And I press the "<icon>" icon
    Then the "<icon>" icon's panel opens
    And I can press "<button>"
    And I can press "<other>"
    When my stream ends
    Then the "<icon>" icon's panel closes
    And I can't press the "<icon>" icon

    Examples:
      | icon          | button           | other                    |
      | Running order | Check everything | Start show               |
      | Giveaway      | New giveaway     | Pick someone in chat now |
