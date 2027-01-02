Feature: What happens shows as lines in chat

  Background:
    Given I am signed in to Twitch

  @core @76/events-as-lines @chat/gifts-counted-once
  Scenario: What viewers do is a line in chat, once each
    When Kettle_Kat follows me
    And SubSam subscribes at tier 1
    And VipVera subscribes at tier 2
    And SubSam resubscribes for month 14, 6 of them in a row, with "still here, still building"
    And Kettle_Kat resubscribes for month 3 with "hello again"
    And SubSam gifts a sub to Kettle_Kat
    And SubSam gifts 5 subs
    And somebody who hides their name gifts 5 subs
    And OtherStreamer raids me with 42 viewers
    Then my chat ends with:
      | who | says                                                | marked                               |
      |     | Kettle_Kat followed                                 |                                      |
      |     | SubSam subscribed                                   |                                      |
      |     | VipVera subscribed at Tier 2                        |                                      |
      |     | SubSam subscribed for 14 months, 6 in a row         | beneath: still here, still building  |
      |     | Kettle_Kat subscribed for 3 months                  | beneath: hello again                 |
      |     | SubSam gifted a sub to Kettle_Kat                   |                                      |
      |     | SubSam gifted 5 subs to the community               |                                      |
      |     | An anonymous gifter gifted 5 subs to the community  |                                      |
      |     | OtherStreamer raided with 42 viewers                |                                      |

  @core @chat/second-message-is-ordinary
  Scenario: Only somebody's first message ever is marked
    When NewHere says "hello" in chat
    And NewHere says "nice base" in chat
    Then my chat ends with:
      | who     | says      | marked        |
      | NewHere | hello     | first message |
      | NewHere | nice base |               |

  @screen @76/first-message-line @chat/how-event-lines-look
  Scenario: A follow is quiet, and what matters stands out
    Given these people did this:
      | who           | did                                    |
      | Kettle_Kat    | followed me                            |
      | SubSam        | subscribed at tier 1                   |
      | SubSam        | gifted 5 subs                          |
      | OtherStreamer | raided me with 42 viewers              |
      | NewHere       | said "hello", their first message ever |
      | ModMina       | announced "hello" in green             |
      | Rookwood      | highlighted "hello" with points        |
    When I open the dashboard
    Then my chat ends with:
      | who      | says                                  | marked                                         |
      |          | Kettle_Kat followed                   | quiet grey                                     |
      |          | SubSam subscribed                     | highlighted                                    |
      |          | SubSam gifted 5 subs to the community | highlighted                                    |
      |          | OtherStreamer raided with 42 viewers  | highlighted                                    |
      | NewHere  | hello                                 | blue, "first message" before the name          |
      | ModMina  | hello                                 | highlighted in green, Announcement             |
      | Rookwood | hello                                 | highlighted in the panel's colour, Highlighted |
    When I open the menu of the line "Kettle_Kat followed"
    Then the page has none of these:
      | choice         |
      | Reply          |
      | Delete message |
    When I press the key "Escape"
    And I press "Chatters"
    Then the Chatters panel says "NewHere · new"

  @screen @76/twitch-pictures @chat/pictures-that-never-came
  Scenario: Chat has Twitch's own pictures, and can be read without them
    Given I have the dashboard open
    When these people chat:
      | who        | says         |
      | Kettle_Kat | nice LUL     |
      | ModMina    | hello        |
      | VipVera    | hello        |
      | SubSam     | hello        |
      | Kettle_Kat | Cheer100 wow |
    Then my chat has the pictures:
      | message                  | picture                                                |
      | Kettle_Kat: nice LUL     | Twitch's picture of LUL, after "nice"                  |
      | ModMina: hello           | Twitch's moderator badge, before the name              |
      | VipVera: hello           | Twitch's VIP badge, before the name                    |
      | SubSam: hello            | my channel's own subscriber badge, before the name     |
      | Kettle_Kat: Cheer100 wow | Twitch's cheer picture with 100 beside it, before "wow" |
    When Twitch's pictures can't be reached
    And Rookwood says "good Kappa" in chat
    Then the Chat panel says "good Kappa"
