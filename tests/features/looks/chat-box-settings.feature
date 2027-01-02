Feature: Change how my chat box shows chat

  @screen @9d/chat-widget-settings
  Scenario: Change my chat box on its page, and find it so when I come back
    Given I have the layout "Main", with:
      | widget | Lines shown |
      | Chat   | 16          |
    When I open the Overlay layouts page
    Then "Chat" is chosen
    And "Lines shown" says "16"
    When I press "One line fewer"
    And I press "One line fewer"
    Then "Lines shown" says "14"
    When I turn off "Show badges"
    And I press "Add a name"
    And I type "nightbot" in "The bot's Twitch name"
    And I press "Add"
    And I choose "Newest at the top" for "Direction"
    And I go to another page and come back
    Then "Lines shown" says "14"
    And "Show badges" is off
    And "nightbot" is in the list
    And "Newest at the top" is chosen

  @screen @looks/older-chat-lines-go
  Scenario: My viewers see each change to the chat box straight away
    Given I have the settings of the widget "Chat" open
    And on stream, "Chat" shows 16 messages, the newest "hello" from ModMina
    When I press "One line fewer"
    And I press "One line fewer"
    Then on stream, "Chat" shows 14 messages, the newest "hello" from ModMina
    When I turn off "Show badges"
    Then on stream, "Chat" has "no moderator badge beside ModMina"
    When I press "Add a name"
    And I type "nightbot" in "The bot's Twitch name"
    And I press "Add"
    And Nightbot says "Follow me!" in chat
    And Kettle_Kat says "first" in chat
    Then viewers don't see "Follow me!"
    And viewers see "first"
    When I choose "Newest at the top" for "Direction"
    And Rookwood says "second" in chat
    Then on stream, "second" is above "first"
