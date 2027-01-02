Feature: What I know about one viewer

  Background:
    Given I am signed in to Twitch

  @screen @60/card-from-chat-name
  Scenario: Open people's cards from chat and from Activity
    Given these people are on the Viewers page:
      | name       | first seen | streams | last here   | watch time          | messages |
      | Kettle_Kat | 3 Mar 2026 | 40      | 5 days ago  | 38 hours 10 minutes | 1203     |
      | Rookwood   | 3 Mar 2026 | 9       | 5 weeks ago | 20 minutes          | 40       |
    And it is "20:20"
    And I am live
    And these people are in my chat:
      | who        | has watched for |
      | Kettle_Kat | 10 minutes      |
    And these people chat:
      | who        | says  |
      | Kettle_Kat | hello |
      | NewHere    | hello |
      | Rookwood   | hello |
    When I open the dashboard
    And I open the menu of Kettle_Kat's message
    And I press "View profile"
    Then Kettle_Kat's card has:
      | part       | says        | under it                |
      | First seen | 3 Mar 2026  | 41 streams since        |
      | Last here  | Today       | before that, Sat 12 Dec |
      | Watch time | 38 h 20 min | 10 min this stream      |
      | Messages   | 1,204       | 1 this stream           |
      | Your roles |             |                         |
      | Your note  |             |                         |
    When I press the key "Escape"
    And I press "Open" on "Rookwood is back after 5 weeks"
    Then Rookwood's card has:
      | part       | says       | under it                |
      | First seen | 3 Mar 2026 | 10 streams since        |
      | Last here  | Today      | before that, Thu 12 Nov |

  @screen @60/new-today
  Scenario: The card of somebody who is new here
    Given it is "20:31"
    And I am live
    And these people chat:
      | who     | says  |
      | NewHere | hello |
    When I open the dashboard
    And I open the menu of NewHere's message
    And I press "View profile"
    Then NewHere's card has:
      | part       | says     | under it            |
      | First seen | Today    | first message 20:31 |
      | Last here  | New here |                     |
    When I type "Found us through a clip" in "Your note"
    And I press the key "Escape"
    Then NewHere is on the Viewers page with:
      | what      | is                      |
      | Your note | Found us through a clip |

  @screen @60/row-opens-card @60/person-menu-and-note
  Scenario: Write a note from the list
    Given these people are on the Viewers page:
      | name       |
      | Kettle_Kat |
    And I am on the Viewers page
    When I press "Kettle_Kat"
    Then Kettle_Kat's card opens
    And the keyboard is on "Your note"
    And the page doesn't say "Stored locally on this PC, and we have no access to it. Never on stream."
    When I press the key "Escape"
    And I go to "Kettle_Kat" with the keyboard
    And I press the key "Enter"
    Then Kettle_Kat's card opens
    And the keyboard is on "Your note"
    When I type "Birthday 12 June" in "Your note"
    Then the page says "Stored locally on this PC, and we have no access to it. Never on stream."
    When I press the key "Escape"
    And I choose "Change the note" in the menu of "Kettle_Kat"
    And I type "Loves copper" in "Your note"
    And I press outside "Your note"
    Then "Kettle_Kat" says "Loves copper"

  @core @60/new-name-keeps-note
  Scenario: A note stays with somebody, whatever they are called, and with my channel
    Given Kettle_Kat is on the Viewers page
    When I write the note "Birthday 12 June" about Kettle_Kat
    And ShowSteward restarts
    Then Kettle_Kat is on the Viewers page with:
      | what      | is               |
      | Your note | Birthday 12 June |
    When Kettle_Kat chats under the new name "Copper_Kat"
    Then only these people are on the Viewers page:
      | name       | your note        |
      | Copper_Kat | Birthday 12 June |
    When I sign in to Twitch as "OtherStreamer"
    Then nobody is on the Viewers page
    When I sign in to Twitch as "MyChannel"
    Then only these people are on the Viewers page:
      | name       | your note        |
      | Copper_Kat | Birthday 12 June |

  @core @viewers/note-before-they-come
  Scenario: A note and a role for somebody who hasn't been here yet
    Given NewHere isn't on the Viewers page
    And I have the role "Friend"
    When I write the note "Friend of Rookwood" about NewHere
    Then NewHere is on the Viewers page with:
      | what       | is                 |
      | Your note  | Friend of Rookwood |
      | First seen | Not yet            |
    When I write the note "" about NewHere
    Then NewHere isn't on the Viewers page
    When I give NewHere the role "Friend"
    And NewHere says "hello" in chat
    Then NewHere is on the Viewers page with:
      | what       | is     |
      | Roles      | Friend |
      | First seen | Today  |

  @screen @viewers/delete-somebody-question
  Scenario: Deleting somebody asks first
    Given these people are on the Viewers page:
      | name       | your note        |
      | Kettle_Kat | Birthday 12 June |
    And I am on the Viewers page
    When I open the menu of "Kettle_Kat"
    Then I can press:
      | button                       |
      | Open their card              |
      | Change the note              |
      | Change their roles           |
      | Delete everything about them |
    When I press "Delete everything about them"
    Then I am asked "Delete what you have on Kettle_Kat?"
    And the page says "Your note, their roles, the dates, the streams, their watch time and their message count go. They start again if they chat again."
    When I answer "Keep it"
    Then "Kettle_Kat" says "Birthday 12 June"
    When I choose "Delete everything about them" in the menu of "Kettle_Kat"
    And I answer "Delete"
    Then I am told "Deleted what you had on Kettle_Kat"
    And "Kettle_Kat" isn't in the list

  @core @60/delete-somebody
  Scenario: Somebody I deleted is gone until they chat again
    Given I am live
    And these people are on the Viewers page:
      | name       | your note    | last here   | streams | messages | watch time |
      | Kettle_Kat | Loves copper | 5 weeks ago | 9       | 12       | 60 minutes |
      | Rookwood   |              | today       | 9       | 0        | 60 minutes |
    And Rookwood is watching
    When Kettle_Kat says "hello" in chat
    Then Activity says "Kettle_Kat is back after 5 weeks"
    When I delete everything about Kettle_Kat
    Then Kettle_Kat isn't on the Viewers page
    And "Loves copper" is in none of ShowSteward's files
    And Activity doesn't say "Kettle_Kat"
    When 10 minutes of my stream are counted
    Then Rookwood is on the Viewers page with:
      | what       | is         |
      | Watch time | 70 minutes |
    And Kettle_Kat isn't on the Viewers page
    When Kettle_Kat says "hello" in chat
    Then Kettle_Kat is on the Viewers page with:
      | what      | is |
      | Streams   | 1  |
      | Messages  | 1  |
      | Your note |    |
