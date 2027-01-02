Feature: Which account ShowSteward talks from

  Background:
    Given I am signed in to Twitch as "comedymonkey"
    And I have the command "!discord", with:
      | what          | is              |
      | Reply in chat | discord.gg/cosy |
      | Cooldown      | None            |

  @core @chat/bot-says-automatic-messages
  Scenario: My bot takes over what ShowSteward says by itself, never what I type
    When Kettle_Kat says "!discord" in chat
    Then ShowSteward says "discord.gg/cosy" in chat
    And Twitch is sent:
      | what    | is              |
      | Message | discord.gg/cosy |
      | From    | comedymonkey    |
    And my chat ends with:
      | who          | says            | marked      |
      | comedymonkey | discord.gg/cosy | ShowSteward |
    When I connect my bot account "comedybot"
    And Kettle_Kat says "!discord" in chat
    Then ShowSteward says "discord.gg/cosy" in chat
    And Twitch is sent:
      | what    | is              |
      | Message | discord.gg/cosy |
      | From    | comedybot       |
    When I say "Evening all" in chat
    Then Twitch is sent:
      | what    | is           |
      | Message | Evening all  |
      | From    | comedymonkey |

  @core @6/bot-could-not-send
  Scenario Outline: My account steps in when the bot can't send, and I am told why
    Given I connected my bot account "comedybot"
    And my bot account can't chat, as "<why>"
    When Kettle_Kat says "!discord" in chat
    Then ShowSteward says "discord.gg/cosy" in chat
    And Twitch is sent:
      | what    | is              |
      | Message | discord.gg/cosy |
      | From    | comedymonkey    |
    And the dashboard says "Your bot account could not send, so messages are coming from your own account."
    And the dashboard says "<words>"

    Examples:
      | why                                       | words                                                                                                   |
      | the chat is in followers-only mode        | Twitch did not post its message because the chat is in followers-only mode.                             |
      | the chat is in subscriber-only mode       | Twitch did not post its message because the chat is in subscriber-only mode.                            |
      | its Twitch sign-in has ended              | Its Twitch sign-in has ended. Connect the bot account again to fix this.                                |
      | it was never allowed to send chat         | It does not have Twitch's permission to send chat messages. Connect the bot account again and allow it. |
      | it sent too much too fast                 | Twitch asked it to slow down.                                                                           |

  @screen @chat/connect-again-has-no-button
  Scenario: Trying the bot again is only offered when it can help
    Given I connected my bot account "comedybot"
    And my bot account can't chat, as "the chat is in followers-only mode"
    And Kettle_Kat said "!discord" in chat
    When I open the dashboard
    Then I can press "Try the bot again"
    When my bot account can't chat, as "its Twitch sign-in has ended"
    Then the dashboard says "Its Twitch sign-in has ended. Connect the bot account again to fix this."
    And the page has no "Try the bot again"

  @core @chat/notice-goes-by-itself
  Scenario Outline: The bot talks again once the reason has gone
    Given I connected my bot account "comedybot"
    And <the reason>
    And ModMina said "!discord" in chat
    And 1 minute passes
    When <this happens>
    Then the dashboard doesn't say "Your bot account could not send, so messages are coming from your own account."
    When ModMina says "!discord" in chat
    Then Twitch is sent:
      | what    | is              |
      | Message | discord.gg/cosy |
      | From    | comedybot       |

    Examples:
      | the reason                                                          | this happens                                     |
      | in my chat, "Followers only" is on                                  | I turn off "Followers only"                      |
      | in my chat, "Followers only" is on                                  | my bot is made a moderator, with the mod view on |
      | my bot account can't chat, as "its Twitch sign-in has ended"        | I connect my bot account "comedybot"             |
      | my bot account can't send 1 message, as "it sent too much too fast" | I press "Try the bot again"                      |
      | my bot account can't send 1 message, as "it sent too much too fast" | 10 minutes pass                                  |

  @core @chat/bot-fails-again
  Scenario: The notice stays or comes back while the bot still can't send
    Given I connected my bot account "comedybot"
    And in my chat, "Followers only" is on
    And in my chat, "Slow mode" is on
    When ModMina says "!discord" in chat
    Then ShowSteward says "discord.gg/cosy" in chat
    And the dashboard says "Twitch did not post its message because the chat is in followers-only mode."
    When I turn off "Slow mode"
    Then the dashboard says "Twitch did not post its message because the chat is in followers-only mode."
    When I turn on "Subscribers only"
    And I press "Try the bot again"
    Then the dashboard doesn't say "Your bot account could not send, so messages are coming from your own account."
    When I turn off "Followers only"
    And ModMina says "!discord" in chat
    And 2 seconds pass
    Then ShowSteward says "discord.gg/cosy" in chat
    And Twitch is sent:
      | what           | is              |
      | Followers only | off             |
      | Message        | discord.gg/cosy |
      | From           | comedymonkey    |
    And the dashboard says "Twitch did not post its message because the chat is in subscriber-only mode."

  @core @chat/no-second-try-without-an-answer @chat/twitch-gave-no-answer
  Scenario: A message that may have been posted is never said twice
    Given I connected my bot account "comedybot"
    And Twitch does as it is asked, but doesn't answer
    When Kettle_Kat says "!discord" in chat
    Then ShowSteward says "discord.gg/cosy" in chat
    And Twitch is sent "Message" 1 time
    When I say "Evening all" in chat
    Then Twitch is sent "Message" 1 time
    And I am told "Twitch did not answer, so ShowSteward cannot tell whether the message was posted. Check chat before sending it again."

  @core @chat/bot-keeps-to-twitchs-pace
  Scenario: A burst of messages keeps to what Twitch allows a bot
    Given I connected my bot account "comedybot"
    When 20 messages are due in chat at once
    Then all 20 are said in chat, in order
    And no more than 18 of them are said within any 30 seconds

  @core @chat/too-many-waiting
  Scenario: Automatic messages don't pile up for ever
    Given 101 messages are waiting to be said in chat
    When Kettle_Kat says "!discord" in chat
    Then ShowSteward doesn't say "discord.gg/cosy" in chat
    And the log says "Chat messages already had 100 waiting, so this did not play."

  @core @chat/viewers-cannot-borrow-twitch-commands
  Scenario Outline: A viewer can't make ShowSteward run one of Twitch's commands
    Given I have the command "!say", with:
      | what          | is     |
      | Reply in chat | {args} |
    When Kettle_Kat says "!say <words>" in chat
    Then nothing is said in chat
    And Rookwood isn't banned

    Examples:
      | words         |
      | /ban Rookwood |
      | .ban Rookwood |

  @core @chat/own-replies-run-no-command
  Scenario: ShowSteward never answers itself
    Given I have the timed message "Say it", with:
      | what    | is       |
      | Message | !discord |
    When the timed message "Say it" runs
    Then ShowSteward says "!discord" in chat
    And ShowSteward doesn't say "discord.gg/cosy" in chat

  @screen @6/line-under-chat-box
  Scenario: A line under the chat box says who messages come from, until I hide it
    When I open the dashboard
    Then the Chat panel says "Sent as comedymonkey. Automatic replies too, until you connect a bot account."
    And I can press:
      | button                        |
      | About who sends chat messages |
      | Bot account                   |
      | Hide                          |
    When the dashboard is as small as it goes
    Then the line under the chat box is one line, and ends in "…"
    When I point at "About who sends chat messages"
    Then the tip says "Automatic messages (command replies, timed messages and rule messages) are sent from your own account, comedymonkey."
    When I connect my bot account "comedybot"
    Then the Chat panel says "Sent as comedymonkey. Automatic replies come from comedybot."
    And the page has no "Bot account"
    When I press "Hide"
    Then the page doesn't say "Sent as comedymonkey"
    And the keyboard is on "Send a message"
