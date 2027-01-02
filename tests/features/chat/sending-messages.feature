Feature: Sending messages from ShowSteward

  Background:
    Given I am signed in to Twitch as "comedymonkey"

  @core @6/send-once-marked-yours @chat/reply-reaches-twitch
  Scenario: What I type is posted once as me, runs my commands and can be a reply
    Given I have the command "!discord", with:
      | what          | is              |
      | Reply in chat | discord.gg/cosy |
    When I say "Evening all" in chat
    Then Twitch is sent:
      | what    | is           |
      | Message | Evening all  |
      | From    | comedymonkey |
    And my chat ends with:
      | who          | says        | marked |
      | comedymonkey | Evening all | you    |
    When I say "!discord" in chat
    Then ShowSteward says "discord.gg/cosy" in chat
    When Kettle_Kat says "what mod is that?" in chat
    And I press "Reply" on Kettle_Kat's message, with "Create!"
    Then Twitch is sent:
      | what     | is                                |
      | Message  | Create!                           |
      | Reply to | Kettle_Kat: what mod is that?     |
    When ModMina chooses "Delete message" for Kettle_Kat on Twitch
    And I press "Reply" on Kettle_Kat's message, with "It is Create"
    Then Twitch is sent:
      | what     | is           |
      | Message  | It is Create |
      | Reply to | nobody       |

  @core @chat/long-message-split
  Scenario Outline: A long message is sent in parts
    When I say <long> characters of ordinary words in chat
    Then Twitch is sent "Message" <parts> times
    And no word is cut in half

    Examples:
      | long | parts |
      | 500  | 1     |
      | 501  | 2     |
      | 1100 | 3     |

  @core @chat/too-long-to-split
  Scenario: A message too long for three parts is not sent
    When I say 1600 characters of ordinary words in chat
    Then nothing is said in chat
    And I am told "It would take more than 3 messages; keep it under about 1500 characters."

  @screen @chat/words-come-back
  Scenario: Typing in the chat box, and getting my words back when they were not sent
    Given I have the dashboard open
    When I type "Evening all, 24/7" in "Send a message"
    And I press the key "Enter"
    Then my chat ends with:
      | who          | says              | marked |
      | comedymonkey | Evening all, 24/7 | you    |
    And "Send a message" is empty
    When Twitch refuses, as "the chat is in slow mode"
    And I type "Right then" in "Send a message"
    And I press the key "Enter"
    Then I am told "Your message was not sent. Twitch did not post the message because the chat is in slow mode."
    And "Send a message" has the words "Right then"
    When Twitch takes a while to answer
    And I type "Hello again" in "Send a message"
    And I press the key "Enter"
    And ShowSteward doesn't answer the page
    Then I am told "Your message was not sent because ShowSteward's background service did not answer. Try again."
    And "Send a message" has the words "Hello again"

  @screen @chat/new-words-not-overwritten
  Scenario: What I typed next is not replaced by the message that failed
    Given I have the dashboard open
    And Twitch takes a while to answer
    When I type "Evening all" in "Send a message"
    And I press the key "Enter"
    And I type "Right then" in "Send a message"
    And Twitch refuses, as "the chat is in slow mode"
    Then "Send a message" has the words "Right then"
    And I am told "Your message was not sent. Twitch did not post the message because the chat is in slow mode."

  @screen @76/me-command-note
  Scenario: ShowSteward says it can't send /me, and keeps it
    Given I have the dashboard open
    When I type "/me waves" in "Send a message"
    Then the Chat panel says "ShowSteward can't send /me: Twitch's way for apps to send chat has no /me. Type your message without it."
    When I press the key "Enter"
    Then ShowSteward isn't asked to do anything
    And "Send a message" has the words "/me waves"
    When I type "waves" in "Send a message"
    Then the Chat panel doesn't say "ShowSteward can't send /me"
