Feature: Viewers ask how long they have been here

  Background:
    Given I am signed in to Twitch
    And I am not live

  @core @66/lookups-in-chat @viewers/lookup-never-tells-notes
  Scenario Outline: A viewer asks about themselves with <command>, and my note and roles are never told
    Given these people are on the Viewers page:
      | name       | your note        | roles  | first seen | streams | watch time          | messages |
      | Kettle_Kat | Birthday 12 June | Friend | 3 Mar 2026 | 41      | 38 hours 20 minutes | 1204     |
    And the command "<command>" is on
    When Kettle_Kat says "<command>" in chat
    Then ShowSteward says "<reply>" in chat

    Examples:
      | command    | reply                                                                    |
      | !watchtime | Kettle_Kat, you've watched for 38 hours 20 minutes since 3 Mar 2026.     |
      | !firstseen | Kettle_Kat, you've been here since 3 Mar 2026. That's 41 streams so far. |
      | !messages  | Kettle_Kat, you've sent 1,204 messages here.                             |

  @core @viewers/nobody-looks-up-others
  Scenario: Nobody can look up somebody else, or ask again too soon
    Given these people are on the Viewers page:
      | name       | messages |
      | Kettle_Kat | 12       |
      | Rookwood   | 3071     |
    And the command "!messages" is on
    And the command "!watchtime" is off
    When Kettle_Kat says "!messages @Rookwood" in chat
    Then ShowSteward says "Kettle_Kat, you've sent 12 messages here." in chat
    When 1 minute passes
    And Kettle_Kat says "!messages" in chat
    Then nothing is said in chat
    When Rookwood says "!watchtime" in chat
    And Rookwood says "!messages" in chat
    Then ShowSteward answers 1 time
    And ShowSteward says "Rookwood, you've sent 3,071 messages here." in chat
    When 2 minutes pass
    And Kettle_Kat says "!messages" in chat
    Then ShowSteward answers Kettle_Kat

  @core @viewers/no-watch-time-yet
  Scenario: Switch !watchtime on, and somebody asks before there is any
    When I turn on the command "!watchtime"
    And ShowSteward restarts
    Then the command "!watchtime" is on
    When NewHere says "!watchtime" in chat
    Then ShowSteward says "NewHere, there's no watch time for you yet. It's counted while the stream is live." in chat
