Feature: Reading my chat in ShowSteward

  Background:
    Given I am signed in to Twitch as "comedymonkey"

  @core @6/messages-arrive @6/message-on-overlay @6/deleted-message-marked
  Scenario: Messages show here and on stream, and what a moderator removes goes from both
    Given on stream, "Chat" is showing
    When these people chat:
      | who        | says               |
      | Kettle_Kat | hello              |
      | Kettle_Kat | buy followers here |
      | Rookwood   | nice base          |
      | SubSam     | good evening       |
    Then my chat ends with:
      | who        | says               | marked |
      | Kettle_Kat | hello              |        |
      | Kettle_Kat | buy followers here |        |
      | Rookwood   | nice base          |        |
      | SubSam     | good evening       |        |
    And on stream, "Chat" has:
      | who        | line               |
      | Kettle_Kat | hello              |
      | Kettle_Kat | buy followers here |
      | Rookwood   | nice base          |
      | SubSam     | good evening       |
    When ModMina chooses "Delete message" for Kettle_Kat on Twitch
    Then on stream, "Chat" has:
      | who        | line         |
      | Kettle_Kat | hello        |
      | Rookwood   | nice base    |
      | SubSam     | good evening |
    When ModMina chooses "Timeout 10m" for Kettle_Kat on Twitch
    Then on stream, "Chat" has:
      | who      | line         |
      | Rookwood | nice base    |
      | SubSam   | good evening |
    When ModMina chooses "Ban" for Rookwood on Twitch
    Then on stream, "Chat" has:
      | who    | line         |
      | SubSam | good evening |
    And my chat ends with:
      | who        | says               | marked  |
      | Kettle_Kat | hello              | removed |
      | Kettle_Kat | buy followers here | removed |
      | Rookwood   | nice base          | removed |
      | SubSam     | good evening       |         |
    When ModMina chooses "Clear chat" on Twitch
    Then viewers don't see "good evening"
    And my chat ends with:
      | who        | says               | marked  |
      | Kettle_Kat | hello              | removed |
      | Kettle_Kat | buy followers here | removed |
      | Rookwood   | nice base          | removed |
      | SubSam     | good evening       | removed |

  @core @chat/other-channel-starts-empty
  Scenario: Signing in again keeps my chat, and another channel starts with an empty one
    Given on stream, "Chat" is showing
    And Kettle_Kat said "hello" in chat
    When I sign in to Twitch as "comedymonkey"
    Then my chat ends with:
      | who        | says  | marked |
      | Kettle_Kat | hello |        |
    When I sign in to Twitch as "OtherStreamer"
    Then my chat is empty
    And viewers don't see "hello"

  @core @chat/newest-messages-kept
  Scenario: A busy chat keeps the newest messages
    When 250 messages are said in chat
    Then my chat has only the newest 200 of them

  @screen @chat/marks-beside-names
  Scenario: An empty chat says so, then each name shows who it is
    Given Rookwood is called "ケトル" on Twitch
    And Kettle_Kat's name is almost black on Twitch
    When I open the dashboard
    Then the Chat panel says "No chat messages yet"
    When these people chat:
      | who        | says  |
      | Kettle_Kat | hello |
      | Rookwood   | hello |
      | SubSam     | hello |
      | VipVera    | hello |
      | ModMina    | hello |
    Then my chat ends with:
      | who               | says  | marked |
      | Kettle_Kat        | hello |        |
      | ケトル (rookwood) | hello |        |
      | SubSam            | hello | sub    |
      | VipVera           | hello | vip    |
      | ModMina           | hello | mod    |
    And Kettle_Kat's name shows in a lighter shade of its colour
    When ModMina chooses "Delete message" for Kettle_Kat on Twitch
    Then Kettle_Kat's message is marked "removed"
    And the Chat panel says "Removed by a moderator"

  @screen @chat/scrolled-up-stays-put
  Scenario: Reading back is not interrupted by new messages
    Given 200 messages were said in chat
    And I have the dashboard open
    When I scroll up in the Chat panel
    And Kettle_Kat says "hello" in chat
    Then the message I was reading hasn't moved
    When I press "New messages below"
    Then "hello" is in view

  @screen @chat/only-one-persons-messages
  Scenario: Reading one person's messages by themselves, and everybody's again
    Given these people chatted:
      | who        | says     |
      | Kettle_Kat | hello    |
      | Rookwood   | hi there |
    And I have the dashboard open
    When I press "Show only their messages" on Kettle_Kat's message
    And Rookwood says "hi" in chat
    Then the Chat panel says "Showing only Kettle_Kat's messages"
    And my chat ends with:
      | who        | says  | marked |
      | Kettle_Kat | hello |        |
    And the page doesn't say "hi there"
    When I press "Show everyone"
    Then my chat ends with:
      | who        | says     | marked |
      | Kettle_Kat | hello    |        |
      | Rookwood   | hi there |        |
      | Rookwood   | hi       |        |
