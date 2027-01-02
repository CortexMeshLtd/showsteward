Feature: When bots flood my chat

  Background:
    Given I am signed in to Twitch
    And "Links" is on

  @screen @50/many-fold-into-one @50/shield-from-folded-line
  Scenario: Many caught messages fold into one line, with shield mode one press away
    Given these messages were caught within 1 minute:
      | for      | how many | from how many people |
      | links    | 12       | 7                    |
      | capitals | 2        | 2                    |
    When I open the dashboard
    Then my chat ends with:
      | who | says                                                                             | marked |
      |     | Deleted 14 messages from 9 people in the last minute: 12 links, 2 capitals.      | grey   |
    When I press "Turn on shield mode"
    Then ShowSteward is asked to "Turn on shield mode"
    And above my chat, "Shield mode" is showing
    And the page has no "Turn on shield mode"

  @screen @chat/when-they-fold
  Scenario: More than five in a minute fold, and open again
    Given these messages were caught within 1 minute:
      | for   | how many | from how many people |
      | links | 5        | 2                    |
    When I open the dashboard
    Then my chat has 5 grey lines
    When these messages are caught within 1 minute:
      | for   | how many | from how many people |
      | links | 1        | 1                    |
    Then my chat has 1 grey line
    When I press "Show it"
    Then my chat lists the 6 messages under it
    And the Chat panel says "Let them post it" 1 time

  @screen @chat/left-ones-counted
  Scenario: The folded line says how many were left
    Given 200 caught messages are waiting to be deleted
    And 9 links were posted within 1 second
    When I open the dashboard
    Then the Chat panel says "9 more came too fast to delete one by one."
    And I can press "Try again"
    And I can press "Turn on shield mode"

  @core @chat/one-time-out-for-a-flood
  Scenario: Thirty links from one person are one time-out
    Given Twitch doesn't answer
    When Kettle_Kat says "imgur.com/a" in chat 30 times
    And Twitch answers again
    Then Twitch is sent "Time out" 1 time
    And Kettle_Kat is timed out for 10 minutes
    And 0 of the messages are left in Twitch chat

  @core @50/too-many-to-delete @chat/one-by-one-again
  Scenario: More than can be deleted one by one, until the flood has passed
    Given on stream, "Chat" is showing
    And 200 caught messages are waiting to be deleted
    When 9 links are posted within 1 second
    Then 9 of the messages are left in Twitch chat
    And viewers don't see "imgur.com/a"
    And Activity says "Too many messages at once for the chat filters to delete them all" 1 time
    And Activity has:
      | line                                                              | button              |
      | Too many messages at once for the chat filters to delete them all | Turn on shield mode |
    When 1 minute passes
    And Kettle_Kat says "imgur.com/a" in chat
    Then Kettle_Kat's message is deleted

  @core @chat/shield-goes-first-in-a-flood
  Scenario: Shield mode does not wait behind the deleting
    Given Twitch takes only 60 more requests this minute
    And 100 links are posted within 1 second
    When I turn on "Shield mode"
    And 1 second passes
    Then in my chat, "Shield mode" is on

  @core @chat/flood-keeps-the-evening
  Scenario: A flood does not push the evening out of Activity
    Given Kettle_Kat followed me
    And SubSam donated £5.00 on Ko-fi
    When 1000 links are posted within 1 minute
    Then Activity says "Kettle_Kat followed"
    And Activity says "SubSam"
