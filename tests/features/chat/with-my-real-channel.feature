Feature: Chat on my real channel, with a second account

  @by-hand @to-build @chat/permission-on-real-twitch
  Scenario: Allowing something on Twitch's own page
    Given my real channel has not let ShowSteward delete messages or turn shield mode on
    When I press "Allow on Twitch" on the Chat filters page, and approve it there
    Then the Chat filters page stops asking by itself
    When I press "Allow it on Twitch" in the Chat panel, and approve it there
    Then the Chat panel stops asking by itself

  @by-hand @to-build @chat/real-chat-both-ways
  Scenario: Chatting, pinning and moderating
    Given my second account has never chatted in my channel, and the chat box is in OBS
    When it says "hello" in my real chat, and I answer from ShowSteward
    Then its line is blue, with "first message" before the name
    And both messages are on Twitch, in ShowSteward and in OBS, once each
    When I pin its message from ShowSteward
    Then it is at the top of Twitch's own chat for the second account too
    When I delete its message, time it out for 1 minute and press "Undo"
    Then Twitch's own chat shows the message deleted
    And the second account can chat again straight away
    When it follows, subscribes and cheers with an emote in the message
    Then each is a line in chat, with Twitch's own pictures

  @by-hand @to-build @chat/caught-in-real-chat
  Scenario: Real links, a real time-out and a real moderator's permit
    Given Links is on for my real channel
    When my second account posts a link twice
    Then neither link is in Twitch's own chat or in OBS
    And it is timed out the second time
    When I press "Undo time-out"
    Then it can chat again
    When a real moderator types "!permit" and its name, and it posts a link
    Then the link stays in Twitch's own chat

  @by-hand @to-build @50/real-flood-shield-mode
  Scenario: Shield mode in a real flood
    Given my second account is posting links as fast as Twitch allows
    When I press "Turn on shield mode"
    Then shield mode goes on at once
    And Twitch shows one time-out for that account, not several

  @by-hand @to-build @chat/modes-in-real-chat
  Scenario: Chat modes, shield mode, blocked words and AutoMod agree with Twitch's own pages
    Given I have Twitch's own chat and moderation page open beside ShowSteward
    When I turn slow mode on with 10 seconds, turn it off, and clear chat
    Then Twitch's own chat shows each of the three
    When I turn shield mode on in ShowSteward, and off again on Twitch
    Then each side shows what the other did within a few seconds
    When I block a word in ShowSteward, and remove it again
    Then it comes and goes on Twitch's own page
    When I switch "Family friendly" on, and off again
    Then AutoMod and the blocked words there changed, and went back

  @by-hand @to-build @chat/real-automod-hold
  Scenario: A real message held by the real AutoMod
    Given AutoMod is on for my real channel, and holds a message from my second account
    When I press "Allow"
    Then the message shows once in Twitch chat

  @by-hand @to-build @chat/real-bot-in-followers-only
  Scenario: A real bot that can't chat gives way, and comes back
    Given my real bot account is not a moderator, and my chat is in followers-only mode
    When ShowSteward has an automatic message to say
    Then it comes from my own account
    When I turn followers-only mode off
    Then the notice goes by itself, and the next automatic message comes from the bot

  @by-hand @to-build @chat/real-shared-chat
  Scenario: Shared chat with a friend's real channel
    Given a friend and I share chat on Twitch
    When a viewer in their channel chats
    Then their message shows here with my friend's picture and name
    When we end shared chat
    Then the blue bar goes

  @by-hand @to-build @chat/covered-in-real-chat-and-by-ear
  Scenario: Covered in real chat, and to the ear
    Given "Cover swear words" is on, on my real channel, and chat is read aloud
    When a second account replies to me with a swear word that has an emote in the middle
    Then OBS shows four stars, and the voice leaves the word out
