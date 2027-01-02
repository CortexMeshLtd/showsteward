Feature: Panels about chat I can add to the dashboard

  @screen @76/add-chat-panels
  Scenario: Three more panels to add
    Given 42 people are watching
    And the next ad is due in 12 minutes
    And I have been live for 2 hours
    And my title is "Building the bridge"
    And my category is "Minecraft"
    And these people are in my chat:
      | who        | messages this stream |
      | Kettle_Kat | 1                    |
      | Rookwood   | 0                    |
    And I have the dashboard open
    When I press "Edit layout"
    And I press "Add panel"
    Then I can press:
      | button      |
      | Chatters    |
      | Ads         |
      | Stream info |
    When I choose "Chatters"
    And I press "Add panel"
    And I choose "Ads"
    And I press "Add panel"
    And I choose "Stream info"
    Then the Chatters panel says:
      | words                     |
      | Chatting · 1 · Kettle_Kat |
      | Watching · 1 · Rookwood   |
    And the Ads panel says:
      | words            |
      | Next ad in       |
      | Run an ad now    |
    And the Stream info panel says:
      | words               |
      | Building the bridge |
      | Category Minecraft  |
      | Viewers 42          |
      | Live for 2:00       |
      | Edit                |

  @screen @chat/chat-panels-signed-out
  Scenario: Signed out, everything about chat says what it needs, once
    Given I am not signed in to Twitch
    And the Chatters panel is on my dashboard
    And the Ads panel is on my dashboard
    And the Stream info panel is on my dashboard
    When I open the dashboard
    Then the Chat panel says "Connect Twitch to see your chat"
    And the Chatters panel says "Connect Twitch to see who is in chat"
    And the Ads panel says "Connect Twitch to see your ads"
    And the Stream info panel says "Connect Twitch to see your stream info"
    And on each of these I can press:
      | on          | buttons        |
      | Chat        | Connect Twitch |
      | Chatters    | Connect Twitch |
      | Ads         | Connect Twitch |
      | Stream info | Connect Twitch |
    And I can't press "Shield"
    And I can't type in "Send a message"
    And the page doesn't say "Sent as"
    And the page doesn't say "to send chat messages"
