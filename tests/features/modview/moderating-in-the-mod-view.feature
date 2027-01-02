Feature: Moderating in the mod view

  Background:
    Given I am live
    And ModMina is "Helper" in my mod view
    And ModMina opened my mod view

  @core @83/live-chat-as-mod
  Scenario: Chat in the mod view, and what Activity says of what a moderator does there
    Given Kettle_Kat is a regular
    When Kettle_Kat says "hello" in chat
    And NewHere says "hello" in chat
    Then in my mod view, these messages are marked:
      | who        | marked        |
      | Kettle_Kat | Regular       |
      | NewHere    | First message |
    When ModMina does this in my mod view:
      | what                | with                  |
      | Delete the message  | Kettle_Kat            |
      | Time out            | NewHere, 10 minutes   |
      | Warn                | SubSam, "No spoilers" |
      | Ban                 | Rookwood              |
      | Shout out           | OtherStreamer         |
      | Turn on shield mode |                       |
    Then Activity has:
      | line                                      | note                           |
      | ModMina turned shield mode on             | mod view, on Twitch as ModMina |
      | ModMina shouted out OtherStreamer         | mod view, on Twitch as ModMina |
      | ModMina banned Rookwood                   | mod view, on Twitch as ModMina |
      | ModMina warned SubSam: "No spoilers"      | mod view, on Twitch as ModMina |
      | ModMina timed out NewHere for 10 minutes  | mod view, on Twitch as ModMina |
      | ModMina deleted a message from Kettle_Kat | mod view, on Twitch as ModMina |
    And Activity doesn't say "hello"

  @screen @modview/done-as-the-mod-herself
  Scenario: What a moderator does in chat is hers on Twitch
    Given Kettle_Kat said "hello" in chat
    When ModMina does this in my mod view:
      | what                | with                  |
      | Delete the message  | Kettle_Kat            |
      | Time out            | NewHere, 10 minutes   |
      | Warn                | SubSam, "No spoilers" |
      | Ban                 | Rookwood              |
      | Shout out           | OtherStreamer         |
      | Turn on shield mode |                       |
    Then her page asks Twitch for these, as ModMina:
      | what                | with                  |
      | Delete the message  | Kettle_Kat            |
      | Time out            | NewHere, 10 minutes   |
      | Warn                | SubSam, "No spoilers" |
      | Ban                 | Rookwood              |
      | Shout out           | OtherStreamer         |
      | Turn on shield mode |                       |
    And nothing is asked of Twitch as me

  @screen @modview/what-a-message-offers @modview/a-warning-needs-a-reason @modview/time-out-lengths
  Scenario: What a message offers on her phone
    Given ModMina opened my mod view on a phone
    And Kettle_Kat said "hello" in chat
    When ModMina presses Kettle_Kat's message
    Then ModMina can press:
      | button                  |
      | Delete this message     |
      | Time out for 10 minutes |
      | Warn                    |
      | Ban                     |
      | Shout out               |
      | Their card              |
    And ModMina can choose these for "Time out":
      | choice |
      | 1 min  |
      | 10 min |
      | 1 hour |
      | 1 day  |
    And "10 min" is chosen for ModMina
    When ModMina presses "Warn" in my mod view
    Then ModMina can't send it until she has typed a reason

  @screen @modview/a-name-opens-their-card @modview/big-things-ask-first @modview/mod-signed-out-of-twitch
  Scenario: Chat on her computer: a viewer's card, two questions, and her Twitch sign-in ending
    Given ModMina opened my mod view on a computer
    And Kettle_Kat said "hello" in chat
    When ModMina presses Kettle_Kat's message
    Then Kettle_Kat's card has her first and last time here, her watch time and her messages
    And ModMina can see "Full record" in my mod view
    When ModMina presses "Ban" in my mod view
    Then ModMina is asked "Ban Kettle_Kat?"
    When ModMina answers "Cancel"
    And ModMina presses "Shield mode" in my mod view
    Then ModMina is asked "Turn on shield mode?"
    When ModMina answers "Cancel"
    Then ShowSteward isn't asked to do anything
    When ModMina's sign-in with Twitch ends
    Then ModMina is told "Your Twitch sign-in has ended"
    And ModMina is told "Deleting, time-outs, bans and warnings wait until you sign in again. Everything else carries on."
    And ModMina can see "Live" in my mod view

  @core @modview/permit-a-link @modview/let-a-caught-message-through @modview/permit-with-links-allowed
  Scenario: Letting somebody post a link
    Given "Links" is on
    And "Capitals" is on
    And Kettle_Kat's message with a link was deleted
    When ModMina does this in my mod view:
      | what                           | with                  |
      | Let the caught message through | Kettle_Kat            |
      | Let them post a link           | SubSam, one link      |
      | Let them post a link           | VipVera, for 1 minute |
    And each of them posts 2 links within 1 minute
    Then their links are:
      | who        | first | second  |
      | Kettle_Kat | stays | deleted |
      | SubSam     | stays | deleted |
      | VipVera    | stays | stays   |
    And Activity has:
      | line                                            |
      | ModMina let VipVera post links for 1 minute     |
      | ModMina let SubSam post one link                |
      | ModMina let Kettle_Kat's caught message through |
    When I turn off "Links"
    And ModMina does this in my mod view:
      | what                 | with                 |
      | Let them post a link | Kettle_Kat, one link |
    Then ModMina is told:
      | words                                                                   |
      | The Links filter is off, so ShowSteward isn't stopping anybody's links. |

  @screen @83/blocked-words-hidden @modview/no-permission-no-blocked-words
  Scenario: Blocked words stay covered, and need my permission on Twitch
    Given ModMina is "Trusted" in my mod view
    And my channel blocks 14 words and phrases, one of them "badword"
    When ModMina opens "Blocked words" in my mod view
    Then ModMina is told "14 blocked words and phrases"
    And ModMina can't see "badword" in my mod view
    When ModMina presses "Show them" in my mod view
    Then ModMina can see "badword" in my mod view
    When ModMina does this in my mod view:
      | what               | with    |
      | Add a blocked word | spoiler |
    Then ModMina is told "15 blocked words and phrases"
    When Twitch no longer lets ShowSteward "Read my blocked words"
    Then ModMina can't see "Blocked words" in my mod view

  @core @83/viewers-and-mod-notes @modview/look-a-viewer-up @modview/my-notes-not-shown-to-mods
  Scenario: Looking a viewer up, and whose notes are whose
    Given Kettle_Kat was first here in March, with 6 hours of watch time, 200 messages, 100 Coins and the role "Regular"
    And I wrote the note "Loves copper" about Kettle_Kat
    When ModMina looks up Kettle_Kat in my mod view
    Then ModMina sees all of that but "Loves copper"
    When I make ModMina "Trusted" in my mod view
    And ModMina does this in my mod view:
      | what       | with                                   |
      | Add a note | Kettle_Kat, "Lovely, helps new people" |
    Then ModMina can't see "Loves copper" in my mod view
    And Kettle_Kat's card has:
      | part  | says                     | under it     |
      | Notes | Lovely, helps new people | From ModMina |
    And Kettle_Kat is under "From mods"
    When I turn on "See your notes on viewers" for ModMina
    And ModMina looks up Kettle_Kat in my mod view
    Then ModMina can see "Loves copper" in my mod view

  @screen @modview/delete-a-mods-note
  Scenario: Deleting a moderator's note
    Given Kettle_Kat's card has a note from ModMina
    When I open Kettle_Kat's card
    And I press "Delete" on "ModMina (mod view)"
    Then Kettle_Kat's card has no note from ModMina
    When I press "Undo"
    Then Kettle_Kat's card has a note from ModMina

  @screen @modview/a-stranger-looked-up
  Scenario: Looking up somebody who was never here
    When ModMina looks up Rookwood in my mod view
    Then ModMina is told "Nobody who has been in chat matches that."
    And Rookwood isn't on the Viewers page
