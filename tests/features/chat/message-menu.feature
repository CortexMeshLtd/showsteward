Feature: What I can do with a message in chat

  Background:
    Given I am signed in to Twitch
    And these people chatted:
      | who        | says              |
      | Rookwood   | nice base         |
      | Kettle_Kat | what mod is that? |

  @screen @6/message-menu-and-reply
  Scenario: The menu of a message, with the mouse and with the keyboard
    When I open the menu of Kettle_Kat's message
    Then the menu has:
      | choice                   |
      | Reply                    |
      | View profile             |
      | Show only their messages |
      | Pin message              |
      | Show on stream           |
      | Delete message           |
      | Timeout: 1m, 10m, 1h     |
      | Warn…                    |
      | Ban…                     |
      | Shoutout                 |
      | Make VIP                 |
      | Make moderator…          |
    When Rookwood says "hello" in chat
    Then the menu hasn't moved, and is still about Kettle_Kat
    When I press the key "Escape"
    Then the menu closes
    And the keyboard is on Kettle_Kat's message
    And ShowSteward isn't asked to do anything
    When I press the key "Up"
    And I press the key "Enter"
    Then the menu is about Rookwood
    And I can press "Reply"

  @screen @chat/reply-says-to-whom
  Scenario: Replying, and thinking better of it
    When I press "Reply" on Kettle_Kat's message
    Then the Chat panel says "Replying to Kettle_Kat"
    And the keyboard is on "Send a message"
    When I type "Create!" in "Send a message"
    And I press "Stop replying"
    Then the page doesn't say "Replying to Kettle_Kat"
    And "Send a message" has the words "Create!"
    When I press the key "Enter"
    Then ShowSteward is asked to "Send a message", with:
      | what     | is      |
      | Message  | Create! |
      | Reply to | nobody  |

  @screen @chat/menu-knows-vips-and-mods
  Scenario: The menu fits the person and the message
    Given these people chatted:
      | who          | says  | marked  |
      | VipVera      | hello | vip     |
      | ModMina      | hello | mod     |
      | me           | hello | you     |
      | NewHere      | hello | removed |
    When I open the menu of VipVera's message
    Then I can press "Remove VIP"
    And the page has no "Make VIP"
    When I open the menu of ModMina's message
    Then I can press "Remove moderator…"
    And the page has no "Make moderator…"
    When I open the menu of my message
    Then the page has none of these:
      | choice               |
      | Delete message       |
      | Timeout for 1 minute |
      | Warn…                |
      | Ban…                 |
      | Shoutout             |
      | Make VIP             |
      | Make moderator…      |
    When I open the menu of NewHere's message
    Then the page has none of these:
      | choice         |
      | Reply          |
      | Delete message |
    And I can press "Timeout for 10 minutes"
    And I can press "Ban…"
