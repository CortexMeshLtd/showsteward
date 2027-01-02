Feature: Who is in my chat

  Background:
    Given I am signed in to Twitch as "comedymonkey"

  @core @chat/chatters-and-viewers-agree @chat/counted-from-the-stream-start
  Scenario: Chatters counts who talked this stream, each person once and never me
    Given I am live
    And these people are in my chat:
      | who          |
      | Kettle_Kat   |
      | Rookwood     |
      | Kettle_Kat   |
      | comedymonkey |
    When Kettle_Kat says "hello" in chat 3 times
    And Rookwood says "hello" in chat
    Then the list "Chatters" has:
      | who        | messages |
      | Kettle_Kat | 3        |
      | Rookwood   | 1        |
    And 2 people are in my chat
    And 2 people have talked this stream
    And the list "Viewers" has:
      | who        | messages this stream |
      | Kettle_Kat | 3                    |
      | Rookwood   | 1                    |
    When my stream ends
    And 1 day passes
    And my stream starts
    And Rookwood says "hello" in chat
    Then 1 person has talked this stream
    And the list "Viewers" has:
      | who        | messages this stream |
      | Kettle_Kat | 0                    |
      | Rookwood   | 1                    |

  @screen @6/chatters-list @76/chatters-talked
  Scenario: Chatters lists who is chatting and who is only watching, and finds somebody
    Given I am live
    And these people are in my chat:
      | who        | messages this stream |
      | Kettle_Kat | 42                   |
      | VipVera    | 1                    |
      | Rookwood   | 0                    |
      | Nightbot   | 0                    |
    When I press "Chatters"
    Then the page says "2 have talked this stream"
    And the page says "Twitch's list includes lurkers and bots and runs a few minutes behind."
    And the list "Chatting" has:
      | who        | note    |
      | Kettle_Kat | 42 msgs |
      | VipVera    | 1 msg   |
    And the list "Watching" has:
      | who      | note |
      | Nightbot | bot  |
      | Rookwood |      |
    When I type "kett" in "Find someone"
    Then the list "Chatting" has:
      | who        |
      | Kettle_Kat |
    When I type "@rook" in "Find someone"
    Then the list "Watching" has:
      | who      |
      | Rookwood |
    When I type "zzz" in "Find someone"
    Then the page says "CHATTING · 0"
    And the page says "WATCHING · 0"

  @screen @chat/talked-recently-off-air @chat/chatters-permission
  Scenario: Off air and without permission, it still says who talked recently
    Given I am not live
    And Twitch has not let ShowSteward "See who is in my chat"
    And Kettle_Kat said "hello" in chat
    When I press "Chatters"
    Then the page says "1 has talked recently."
    And the page says "ShowSteward does not have Twitch's permission to see who is in your chat yet. Choose Allow on Twitch."
    And the list "Chatting" has:
      | who        |
      | Kettle_Kat |

  @screen @6/viewer-card @6/viewer-card-actions-in-reach
  Scenario: A viewer's card says who they are, with what I can do straight under their name
    Given Kettle_Kat on Twitch has:
      | what       | is                |
      | Account    | made 3 years ago  |
      | Follows me | since 10 days ago |
      | Subscribed | tier 1            |
      | VIP        | yes               |
    And these people chatted:
      | who        | says  |
      | Kettle_Kat | hello |
      | Rookwood   | hi    |
    And the dashboard is 1366 by 768
    When I press "Chatters"
    And I press "Kettle_Kat"
    Then Kettle_Kat's card has:
      | what            | is              |
      | Account created | 3 years ago     |
      | Following you   | 10 days         |
      | Subscription    | Tier 1          |
      | Role            | VIP, not banned |
      | Recent messages | hello           |
    When I press "Back to chatters"
    Then the list "Chatting" has:
      | who        |
      | Kettle_Kat |
      | Rookwood   |
    When I press "View profile" on Rookwood's message
    Then Rookwood's card opens
    And the page has no "Back to chatters"
    And under the name I can press:
      | button         |
      | Timeout 10m    |
      | Warn           |
      | Ban            |
      | Shoutout       |
      | Make VIP       |
      | Make moderator |
    And "Timeout 10m" is in view
    And "Ban" is in view

  @screen @chat/card-of-somebody-stopped
  Scenario: The card of someone timed out or banned can undo it
    Given it is "Friday 21:30"
    And Kettle_Kat is timed out for 10 minutes
    When I open Kettle_Kat's card
    Then the page says "timed out until 21:40"
    And I can press "End timeout"
    And the page has no "Timeout 10m"
    When ModMina chooses "Ban" for Kettle_Kat on Twitch
    Then the page says "banned"
    And I can press "Unban"
    And the page has no "Ban"

  @screen @chat/card-says-not-known
  Scenario: What Twitch won't say is "Not known", never a guess
    Given Twitch has not let ShowSteward "Alerts"
    When I open Kettle_Kat's card
    Then Kettle_Kat's card has:
      | what          | is        |
      | Following you | Not known |
      | Subscription  | Not known |
    And the page says "Twitch did not share follows and subs (the alerts permission)."

  @core @chat/card-of-a-closed-account
  Scenario: Somebody whose account has gone
    Given Twitch has no account called "Kettle_Kat"
    When I open Kettle_Kat's card
    Then I am told "Twitch has no account by that name. It may have been closed or suspended."
