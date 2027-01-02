Feature: The emote wall

  @screen @9g/emoji-float-up
  Scenario: What floats up when people chat
    Given I have the widget "Emote wall", with:
      | what        | is  |
      | Emoji too   | off |
      | Per message | 3   |
    And I have the widget "Chat", with:
      | what            | is        |
      | Hide these bots | StreamBot |
    And I share my chat with OtherStreamer
    When these people chat:
      | who                              | says                                    |
      | Kettle_Kat                       | creepHug                                |
      | Kettle_Kat                       | 🎉                                      |
      | Kettle_Kat                       | hello everyone                          |
      | Kettle_Kat                       | !hug lurkWave                           |
      | StreamBot                        | botBeep                                 |
      | a viewer in OtherStreamer's chat | theirHype                               |
      | Rookwood                         | oneBlock twoBlock treeBlock fourB fiveB |
    Then these emotes float up:
      | emote     | times |
      | creepHug  | 1     |
      | oneBlock  | 1     |
      | twoBlock  | 1     |
      | treeBlock | 1     |
    When I change the widget "Emote wall" to have:
      | what      | is |
      | Emoji too | on |
    And these people chat:
      | who        | says           |
      | Kettle_Kat | 🎉             |
      | Kettle_Kat | creepHug 🔥    |
      | Rookwood   | hello everyone |
    Then these emotes float up:
      | emote    | times |
      | 🎉       | 1     |
      | creepHug | 1     |
      | 🔥       | 1     |

  @screen @overlays/chat-burst-floats-up
  Scenario: Try the emote wall with a pretend burst of chat
    Given my overlay is open in OBS
    And I have the widget "Emote wall", with:
      | what      | is |
      | Emoji too | on |
    And "Demo in OBS" is off
    When I open the Overlay layouts page
    And I choose "Chat burst" in the menu of "Test"
    Then the page doesn't say "This test will not show in OBS"
    When I answer "Send test"
    Then emotes and emoji float up
    And nothing is said in chat

  @core @overlays/bots-hidden-in-any-chat-box
  Scenario: A bot hidden in any chat box is left out of the emote wall
    Given I have the layout "Main", with:
      | widget     |
      | Emote wall |
    And I have the layout "BRB", with:
      | widget | Hide these bots |
      | Chat   | StreamBot       |
    When my overlay opens
    Then the emote wall leaves out "StreamBot"

  @screen @overlays/too-many-emotes-at-once
  Scenario: More emotes than the wall may show at once
    Given I have the widget "Emote wall", with:
      | what              | is  |
      | On screen at once | 20  |
      | Combo burst       | off |
    When 20 people say "creepHug" in chat
    Then on stream, "Emote wall" has 20 emotes
    When 100 people say "lurkWave" in chat
    And 1 second passes
    Then on stream, "Emote wall" has 20 emotes
    When 30 seconds pass
    Then these emotes float up:
      | emote    | times |
      | creepHug | 20    |

  @screen @9g/emote-combo @9g/emote-wall-off
  Scenario: Try a combo in the preview, and switch the wall off
    Given I have the settings of the widget "Emote wall" open
    When I press "Look closer"
    And I press "Try a combo"
    Then the preview shows:
      | words            |
      | ×8               |
      | 8 people at once |
    And I am told "A combo of 8 played in the preview"
    And ShowSteward isn't asked to do anything
    When I press "Close"
    And I turn off "Emote wall on or off"
    Then the page says "Nothing floats on stream. Your settings are kept."
    When I press "Look closer"
    Then the page says "Off: nothing on stream"
    And I can't press "Try a combo"

  @screen @overlays/when-a-combo-starts
  Scenario: When the same emote makes a combo, and when it goes
    Given I have the widget "Emote wall", with:
      | what        | is       |
      | Combo burst | on       |
      | Starts at   | 3 people |
    When 2 people say "creepHug" in chat
    And Kettle_Kat says "lurkWave" in chat 5 times
    And 2 people say "slowPoke" in chat
    And 11 seconds pass
    And SubSam says "slowPoke" in chat
    Then viewers don't see "people at once"
    When 3 people say "hypeTrain" in chat
    Then viewers see:
      | words            |
      | hypeTrain        |
      | ×3               |
      | 3 people at once |
    When SubSam says "hypeTrain" in chat
    And VipVera says "hypeTrain" in chat
    Then viewers see:
      | words            |
      | hypeTrain        |
      | ×5               |
      | 5 people at once |
    When 3 seconds pass
    Then viewers don't see "people at once"

  @screen @overlays/combo-burst-off
  Scenario: The wall switched off and on, with no combos
    Given I have the widget "Emote wall", with:
      | what        | is       |
      | Combo burst | off      |
      | Starts at   | 3 people |
      | Size        | 100      |
    When 5 people say "creepHug" in chat
    Then these emotes float up:
      | emote    | times | size |
      | creepHug | 5     | 100  |
    And viewers don't see "people at once"
    When I turn off the widget "Emote wall"
    And Kettle_Kat says "lurkWave" in chat
    Then on stream, "Emote wall" isn't showing
    When I turn on the widget "Emote wall"
    And Kettle_Kat says "creepHug" in chat
    Then these emotes float up:
      | emote    | times | size |
      | creepHug | 1     | 100  |

  @core @9g/rule-turns-wall-off
  Scenario: A rule turns the emote wall on or off
    Given I have the widget "Emote wall"
    And I have these rules:
      | name | step                            |
      | Off  | Emote wall on or off: Off       |
      | On   | Emote wall on or off: On        |
      | Flip | Emote wall on or off: Switch it |
    When the rule "Off" runs
    Then the widget "Emote wall" is off
    When the rule "On" runs
    Then the widget "Emote wall" is on
    When the rule "Flip" runs
    Then the widget "Emote wall" is off
    When the rule "Flip" runs
    Then the widget "Emote wall" is on

  @core @overlays/rule-with-no-wall-to-turn
  Scenario Outline: A rule turns on an emote wall nobody can see
    Given the layout "Game" has:
      | widget     | is     |
      | Emote wall | <Game> |
    And the layout "Breaks" has:
      | widget     | is        |
      | Emote wall | not in it |
    And the layout "<on stream>" is on stream
    And I have these rules:
      | name | step                     |
      | On   | Emote wall on or off: On |
    When the rule "On" runs
    Then the rule "On" says "<result>"

    Examples:
      | Game      | on stream | result                                                                          |
      | not in it | Game      | There is no emote wall on the overlay. Add one in Overlay layouts.              |
      | hidden    | Game      | The emote wall is on. Not shown: the Game layout hides the emote wall.          |
      | showing   | Breaks    | The emote wall is on. Not shown: the Breaks layout doesn't have the emote wall. |

  @screen @9g/follow-the-theme
  Scenario: The stream's own widgets take the theme's look
    Given I have the widget "Event list"
    And I have the widget "Top of the stream"
    And I have the widget "Emote wall"
    And Kettle_Kat cheered 500 bits
    When I choose the theme "Neon"
    And 3 people say "hypeTrain" in chat
    Then on stream, these are drawn in the theme "Neon":
      | what              |
      | Event list        |
      | Top of the stream |
      | Emote wall        |
    And on stream, "Emote wall" says "3 people at once"
    When I choose the theme "Cosy"
    Then on stream, these are drawn in the theme "Cosy":
      | what              |
      | Event list        |
      | Top of the stream |
      | Emote wall        |
    And on stream, "Event list" has:
      | who        | what     |
      | Kettle_Kat | 500 bits |
    And on stream, "Top of the stream" has:
      | row         | who        | amount   |
      | Top cheerer | Kettle_Kat | 500 bits |
      | Top gifter | Be the first | |
      | Biggest donation | Be the first | |
