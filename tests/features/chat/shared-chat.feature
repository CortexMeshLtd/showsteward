Feature: Shared chat with other channels

  Background:
    Given I am signed in to Twitch

  @core @6c/shared-chat-starts @6c/shared-chat-ends
  Scenario: Shared chat starts, grows, is still known after a restart, and ends
    When OtherStreamer joins my shared chat
    Then my chat has the line "Shared chat started. OtherStreamer joined you."
    And above my chat, "Shared chat" has:
      | what                | is            |
      | With                | OtherStreamer |
      | Show other channels | on            |
    When CosyBuilder joins my shared chat
    Then my chat has the line "Shared chat changed. Now with OtherStreamer and CosyBuilder."
    When ShowSteward restarts
    Then above my chat, "Shared chat" has:
      | what | is                            |
      | With | OtherStreamer and CosyBuilder |
    When my shared chat ends
    Then my chat has the line "Shared chat ended. Chat is just yours again."
    And above my chat, "Shared chat" isn't showing
    When 5 seconds pass
    And "hello", which Rookwood said in OtherStreamer's chat just before that, reaches ShowSteward
    Then above my chat, "Shared chat" isn't showing
    And the Chat panel doesn't say "hello"

  @core @chat/who-joined-whom
  Scenario Outline: The line says whose shared chat I joined
    When I join OtherStreamer's shared chat, beside "<who>"
    Then my chat has the line "<line>"

    Examples:
      | who         | line                                                                          |
      | nobody      | Shared chat started. You joined OtherStreamer's shared chat.                  |
      | CosyBuilder | Shared chat started. You joined OtherStreamer's shared chat with CosyBuilder. |

  @core @6c/other-channels-commands-ignored @chat/messages-from-other-channels
  Scenario: Their messages show with where they are from, and nothing in their channel sets anything off here
    Given I am live
    And I share chat with OtherStreamer
    And on stream, "Chat" is showing
    And I have the command "!hello"
    And my viewer points are called "Coins"
    When Rookwood says "hello" in OtherStreamer's chat
    Then viewers see "hello"
    And my chat ends with:
      | who      | says  | marked             |
      | Rookwood | hello | from OtherStreamer |
    When Rookwood says "!hello" in OtherStreamer's chat
    Then my chat ends with:
      | who      | says   | marked             |
      | Rookwood | hello  | from OtherStreamer |
      | Rookwood | !hello | from OtherStreamer |
    And nothing is said in chat
    And nobody's Coins change
    When Rookwood follows OtherStreamer
    And Rookwood subscribes to OtherStreamer
    And Rookwood raids OtherStreamer
    Then no alert plays
    And nobody's Coins change
    And my chat ends with:
      | who      | says                                                                                 | marked             |
      | Rookwood | hello                                                                                | from OtherStreamer |
      | Rookwood | !hello                                                                               | from OtherStreamer |
      |          | In OtherStreamer's chat: Rookwood subscribed. No alert plays for it here.            |                    |
      |          | In OtherStreamer's chat: Rookwood raided them. No alert plays for it here.           |                    |

  @core @chat/other-channels-off-stream @chat/still-hidden-after-restart
  Scenario: Hiding the other channels counts on stream as well, and is kept
    Given I share chat with OtherStreamer
    And on stream, "Chat" is showing
    When Rookwood says "hello" in OtherStreamer's chat
    Then viewers see "hello"
    When I turn off "Show other channels"
    And Rookwood says "again" in OtherStreamer's chat
    Then viewers don't see "hello"
    And viewers don't see "again"
    When ShowSteward restarts
    And Rookwood says "anybody there?" in OtherStreamer's chat
    Then "Show other channels" is off
    And viewers don't see "anybody there?"
    When I turn on "Show other channels"
    And Rookwood says "good evening" in OtherStreamer's chat
    Then viewers see "good evening"
    And viewers don't see "again"

  @screen @6c/other-channels-message-menu @chat/why-their-command-did-nothing
  Scenario: Their viewers are not mine to moderate, and everyone reads what I send
    Given I share chat with OtherStreamer
    And Rookwood said "!hello" in OtherStreamer's chat
    When I open the dashboard
    Then "Send a message" says "Send a message to everyone in shared chat"
    And my chat has the pictures:
      | message          | picture                                  |
      | Rookwood: !hello | OtherStreamer's picture and name, in front |
    And the Chat panel says "commands only run for your own chat"
    When I open the menu of Rookwood's message
    Then the menu has:
      | choice                   |
      | View profile             |
      | Show only their messages |
      | Show on stream           |
    And the page says "They are OtherStreamer's viewer, so ShowSteward doesn't offer replies, timeouts, bans or pins for them."
    When I choose "View profile"
    Then Rookwood's card opens
    And the page has none of these:
      | button         |
      | Timeout 10m    |
      | Warn           |
      | Ban            |
      | Shoutout       |
      | Make VIP       |
      | Make moderator |

  @screen @6c/hide-other-channels
  Scenario: Hiding the other channels here, and showing them again in their place
    Given I share chat with OtherStreamer
    And Kettle_Kat said "hello" in chat
    And Rookwood said 14 messages in OtherStreamer's chat
    And I have the dashboard open
    When I turn off "Show other channels"
    Then my chat ends with:
      | who        | says  | marked |
      | Kettle_Kat | hello |        |
    And the Chat panel says "14 messages from their chats hidden"
    When I turn on "Show other channels"
    Then Rookwood's 14 messages are back in their place, after "hello"
