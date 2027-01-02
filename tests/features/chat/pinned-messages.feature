Feature: Pinning a message in chat

  Background:
    Given I am signed in to Twitch as "comedymonkey"
    And these people chatted:
      | who        | says                       |
      | Rookwood   | server opens at 8          |
      | Kettle_Kat | the bridge is finally done |

  @core @6b/pin-message @chat/unpinned
  Scenario: Pinning a viewer's message for everyone, then another, and unpinning it
    Given it is "Friday 20:31"
    When I press "Pin message" on Kettle_Kat's message
    Then on Twitch, the pinned message is "the bridge is finally done"
    And above my chat, "Pinned message" has:
      | what      | is                         |
      | Says      | the bridge is finally done |
      | Pinned by | me                         |
      | At        | 20:31                      |
    When I press "Pin message" on Rookwood's message
    Then on Twitch, the pinned message is "server opens at 8"
    And above my chat, "Pinned message" has:
      | what | is                |
      | Says | server opens at 8 |
    When I press "Unpin"
    Then on Twitch, the pinned message is ""
    And above my chat, "Pinned message" isn't showing

  @screen @chat/pin-bar
  Scenario: The bar says who pinned it
    Given it is "Friday 20:31"
    And I have the dashboard open
    When I press "Pin message" on Kettle_Kat's message
    Then the Chat panel says "Pinned by you at 20:31 · everyone in chat sees it at the top"
    And I can press "Unpin"
    When my rule "Birthdays" pins Rookwood's message
    Then the Chat panel says 'Pinned by your rule "Birthdays" at 20:31 · everyone in chat sees it at the top'
    And I can press "Unpin"

  @core @chat/pin-goes-when-my-chat-does
  Scenario Outline: The pin's bar goes with my stream and my channel
    Given I am live
    When I press "Pin message" on Kettle_Kat's message
    Then above my chat, "Pinned message" is showing
    When <this happens>
    Then above my chat, "Pinned message" isn't showing

    Examples:
      | this happens                            |
      | my stream ends                          |
      | I sign in to Twitch as "OtherStreamer"  |

  @core @chat/pin-refused
  Scenario Outline: When it can't be pinned, I am told why
    When <the case>
    And I press "Pin message" on Kettle_Kat's message
    Then I am told "<told>"
    And above my chat, "Pinned message" isn't showing

    Examples:
      | the case                                                | told                                                                                                             |
      | ModMina chooses "Pin" for Rookwood on Twitch            | A message is already pinned in your chat. Unpin it on Twitch first, then try again.                              |
      | ModMina chooses "Delete message" for Kettle_Kat on Twitch | The message was deleted before Twitch could pin it.                                                              |

  @core @chat/rule-pins-a-viewers-message
  Scenario: The rule pins what the viewer said, in the rule's name
    Given I have the rule "Birthdays", with:
      | what        | is                                                   |
      | Starts when | Someone says "!pinme"                                |
      | Step        | Pin a chat message: the message that started the rule |
    When Kettle_Kat says "!pinme happy birthday SubSam" in chat
    Then on Twitch, the pinned message is "!pinme happy birthday SubSam"
    And above my chat, "Pinned message" has:
      | what      | is                |
      | Pinned by | my rule Birthdays |

  @core @chat/rule-pins-a-new-message
  Scenario: A new message the rule pins is from my own account, and runs no command
    Given I connected my bot account "comedybot"
    And I have the command "!discord", with:
      | what          | is              |
      | Reply in chat | discord.gg/cosy |
    And I have the rule "Echo", with:
      | what        | is                                         |
      | Starts when | Someone chats                              |
      | Step        | Pin a chat message: a new one, "{message}" |
    When Kettle_Kat says "!discord" in chat
    Then Twitch is sent:
      | what    | is              |
      | Message        | !discord        |
      | From           | comedymonkey    |
      | Pinned message | !discord        |
      | Message        | discord.gg/cosy |
      | From           | comedybot       |
    And on Twitch, the pinned message is "!discord"
    And no bot takes the pinned message for a command

  @core @chat/pin-rule-tested @chat/shield-rule-tested
  Scenario Outline: Testing a rule only says what it would do in my chat
    Given I have the rule "Safety", with:
      | what        | is            |
      | Starts when | Someone chats |
      | Step        | <step>        |
    When I test the rule "Safety"
    Then I am told "Test run: would <do>"
    And nothing is sent to Twitch
    And in my chat, "Shield mode" is off

    Examples:
      | step                                                  | do                                    |
      | Pin a chat message: the message that started the rule | pin the message that started the rule |
      | Turn shield mode on or off: On                        | turn shield mode on                   |

  @screen @6b/rule-pins-message @6c/rule-turns-shield
  Scenario: Making a rule that pins a message or turns shield mode on
    Given I have the rule "Safety", with:
      | what        | is            |
      | Starts when | Someone chats |
    When I open the rule "Safety"
    And I add the step "Pin a chat message"
    Then I can choose these for "Which message":
      | choice                            |
      | The message that started it       |
      | A new message                     |
    And the page says "Pinned at the top of your Twitch chat for everyone until you unpin it or the stream ends"
    When I add the step "Turn shield mode on or off"
    Then I can choose these for "Turn shield mode":
      | choice        |
      | On            |
      | Off           |
      | The other way |
    And the page says "With the settings you chose for it on Twitch"
