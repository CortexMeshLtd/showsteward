Feature: The top of the Chat panel

  Background:
    Given I am signed in to Twitch

  @screen @6/chat-head-controls @6c/shield-button-in-header
  Scenario: The controls name what is going on, and the least needed go first in a narrow panel
    Given 1482 people are in my chat
    And "Slow mode" is set to "10 seconds"
    And in my chat, "Slow mode" is on
    When I open the dashboard
    Then the top of the Chat panel has, on one row:
      | button               |
      | Shield               |
      | Chatters 1,482       |
      | Raid                 |
      | Chat modes: Slow 10s |
      | ⋯                    |
    When the Chat panel is made "a little narrow"
    Then the top of the Chat panel has, on one row:
      | button         |
      | Shield         |
      | Chatters 1,482 |
      | Raid           |
      | ⋯              |
    When I press "…" on "Chat"
    And I choose "Chat modes"
    Then I can press:
      | button           |
      | Slow mode        |
      | Followers only   |
      | Subscribers only |
      | Emotes only      |
      | Unique chat      |
      | Clear chat…      |
    When the Chat panel is made "narrower still"
    Then the top of the Chat panel has, on one row:
      | button |
      | Shield |
      | 1,482  |
      | Raid   |
      | ⋯      |

  @screen @chat/button-names-the-mode
  Scenario Outline: The Chat modes button names the mode that is on
    Given in my chat, "<mode>" is on
    When I open the dashboard
    Then the page says "<words>"

    Examples:
      | mode             | words                   |
      | Followers only   | Chat modes: Followers   |
      | Subscribers only | Chat modes: Subs only   |
      | Emotes only      | Chat modes: Emotes only |
      | Unique chat      | Chat modes: Unique      |

  @screen @chat/modes-that-are-on
  Scenario: The Chat modes button counts what it can't name
    Given I have the dashboard open
    And the Chat panel is made "wide"
    When ModMina turns on "Slow mode, 10 seconds" on Twitch
    And ModMina turns on "Followers only" on Twitch
    Then the page says "Chat modes: Slow 10s, Followers"
    When the Chat panel is made "too narrow for both names"
    Then the page says "Modes: 2 on"
    When the Chat panel is made "wide"
    And ModMina turns off "Slow mode" on Twitch
    And ModMina turns off "Followers only" on Twitch
    Then I can press "Chat modes"

  @screen @6/side-panels-below-top-bar @chat/panic-with-a-side-panel-open
  Scenario: A side panel leaves the top bar in sight, and Panic works
    Given the next ad is due in 12 minutes
    And I am live
    And Kettle_Kat said "hello" in chat
    And I have the dashboard open
    When I press "Raid"
    Then the whole top bar is in view, with Panic, the ad timer and how long I have been live
    When I press "View profile" on Kettle_Kat's message
    Then the whole top bar is in view, with Panic, the ad timer and how long I have been live
    When I press "Chatters"
    Then the whole top bar is in view, with Panic, the ad timer and how long I have been live
    When I hold "Panic" until it goes
    Then ShowSteward is asked to "Set off panic"

  @screen @6c/strips-fold-into-chips @chat/one-bar-stays-a-bar
  Scenario: One bar stays a bar, and more fold into one row of chips
    Given Rookwood said "server opens at 8" in chat
    And Kettle_Kat said "hello" in chat
    And in my chat, "Shield mode" is on
    When I open the dashboard
    Then the Chat panel says "Shield mode is on"
    And the page doesn't say "Shield mode on"
    When I press "Pin message" on Rookwood's message
    Then the Chat panel has the chips:
      | chip                |
      | Shield mode on      |
      | Pinned: Rookwood: … |
    And the page doesn't say "Shield mode is on"
    When OtherStreamer joins my shared chat
    And I press "Show on stream" on Kettle_Kat's message
    Then the Chat panel has the chips:
      | chip                      |
      | Shield mode on            |
      | Shared with OtherStreamer |
      | Pinned: Rookwood: …       |
      | On stream: Kettle_Kat     |
    When the dashboard is 1366 by 768
    Then the messages have more than half of the Chat panel

  @screen @chat/chips-have-the-bars-buttons @chat/chip-closed-with-escape
  Scenario: Each chip opens what its bar had, and Escape closes it
    Given the Chat panel has the chips:
      | chip                      |
      | Shield mode on            |
      | Shared with OtherStreamer |
      | Pinned: Rookwood: hello   |
      | On stream: Kettle_Kat     |
    And I have the dashboard open
    When I press "Shield mode on"
    Then I can press "Turn off"
    When I press "Shared with OtherStreamer"
    Then I can press "Show other channels"
    When I press "On stream: Kettle_Kat"
    Then I can press "Hide"
    When I press "Pinned: Rookwood: hello"
    Then I can press "Unpin"
    When I press the key "Escape"
    Then the page has no "Unpin"
    And the keyboard is on "Pinned: Rookwood: hello"
