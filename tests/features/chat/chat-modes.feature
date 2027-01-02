Feature: Chat modes and clearing chat

  Background:
    Given I am signed in to Twitch

  @core @6/chat-modes-and-clear
  Scenario Outline: I can turn each chat mode on and off
    When I turn on "<mode>"
    Then in my chat, "<mode>" is on
    And the other chat modes are as they were
    When I turn off "<mode>"
    Then in my chat, "<mode>" is off
    And the other chat modes are as they were

    Examples:
      | mode             |
      | Slow mode        |
      | Followers only   |
      | Subscribers only |
      | Emotes only      |
      | Unique chat      |

  @core @chat/mode-changed-on-twitch
  Scenario: Modes changed on Twitch show here, and one Twitch won't change stays as it was
    Given I closed ShowSteward
    And ModMina turned on "Followers only" on Twitch
    When I start ShowSteward
    Then in my chat, "Followers only" is on
    When ModMina turns on "Slow mode, 10 seconds" on Twitch
    Then in my chat, "Slow mode" is on
    And "Slow mode" is set to "10 seconds"
    When ModMina turns off "Slow mode" on Twitch
    And Twitch can't be reached
    And I turn on "Slow mode"
    Then I am told "Twitch could not be reached, so nothing was changed. Try again."
    And in my chat, "Slow mode" is off

  @core @chat/chat-cleared
  Scenario: Clearing chat empties it for everyone
    Given Kettle_Kat said "hello" in chat
    When I press "Clear chat"
    Then Twitch is sent "Clear chat" 1 time
    And I am told "Chat cleared"
    And my chat ends with:
      | who        | says  | marked  |
      | Kettle_Kat | hello | removed |

  @screen @76/slow-mode-wait
  Scenario: Choosing a wait for slow mode, and a question before chat is cleared
    Given I opened "Chat modes"
    When I open "Slow mode wait between messages"
    Then I can choose these for "Slow mode wait between messages":
      | choice     |
      | 3 seconds  |
      | 5 seconds  |
      | 10 seconds |
      | 20 seconds |
      | 30 seconds |
      | 1 minute   |
      | 2 minutes  |
    When I choose "10 seconds"
    Then "Slow mode wait between messages" is set to "10 seconds"
    And in my chat, "Slow mode" is off
    And ShowSteward isn't asked to do anything
    When I turn on "Slow mode"
    Then ShowSteward is asked to "Turn on slow mode", with:
      | what | is         |
      | Wait | 10 seconds |
    When I choose "1 minute"
    Then ShowSteward is asked to "Turn on slow mode", with:
      | what | is         |
      | Wait | 60 seconds |
    When I choose "Clear chat…"
    Then I am asked "Clear chat for everyone?"
    And the page says "This removes every message from chat for all viewers. It can't be undone."
    And ShowSteward isn't asked to do anything
