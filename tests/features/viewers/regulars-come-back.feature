Feature: ShowSteward tells me when a regular is back

  Background:
    Given I am signed in to Twitch

  @core @60/regular-is-back
  Scenario: I'm told once about each regular who comes back
    Given these people are on the Viewers page:
      | name       | streams chatted in | last here   | your note    | since then               |
      | Kettle_Kat | 9                  | 5 weeks ago | Loves copper |                          |
      | SubSam     | 9                  | 5 weeks ago |              | timed out for 10 minutes |
      | Rookwood   | 9                  | 5 weeks ago |              |                          |
      | VipVera    | 9                  | 5 weeks ago |              |                          |
    When Kettle_Kat says "hello" in chat
    Then Activity has:
      | line                             | note           |
      | Kettle_Kat is back after 5 weeks | "Loves copper" |
    And nothing shows on stream
    And I hear nothing
    When my stream starts
    And Kettle_Kat says "here we go" in chat
    And SubSam says "hello" in chat
    Then Activity says "Kettle_Kat is back after 5 weeks" 1 time
    And Activity says "SubSam is back after 5 weeks" 1 time
    When Rookwood is watching
    And 5 minutes of my stream are counted
    Then Activity says "Rookwood is back after 5 weeks" 1 time
    When I turn off "Tell me when a regular comes back"
    And VipVera says "hello" in chat
    Then VipVera is on the Viewers page with:
      | what      | is    |
      | Last here | Today |
    And Activity doesn't say "VipVera is back"

  @core @60/banned-not-announced
  Scenario: Who I'm not told about
    Given I am live
    And these people are on the Viewers page:
      | name       | streams chatted in | streams | last here   | since then                 |
      | Rookwood   | 9                  | 9       | 3 weeks ago |                            |
      | SubSam     | 4                  | 4       | 5 weeks ago |                            |
      | VipVera    | 0                  | 9       | 5 weeks ago |                            |
      | ModMina    | 9                  | 9       | 5 weeks ago | banned, and unbanned today |
      | Kettle_Kat | 9                  | 9       | 5 weeks ago |                            |
    When these people chat:
      | who        | says  |
      | Rookwood   | hello |
      | SubSam     | hello |
      | VipVera    | hello |
      | ModMina    | hello |
      | NewHere    | hello |
      | Kettle_Kat | hello |
    Then Activity says "is back after" 1 time
    And Activity says "Kettle_Kat is back after 5 weeks" 1 time

  @core @viewers/away-words
  Scenario: How long somebody was away
    Given I am live
    And these people are on the Viewers page:
      | name       | streams chatted in | last here     |
      | Kettle_Kat | 9                  | 4 weeks ago   |
      | Rookwood   | 9                  | 8 weeks ago   |
      | SubSam     | 9                  | 70 days ago   |
      | VipVera    | 9                  | 13 months ago |
      | ModMina    | 9                  | 25 months ago |
    When these people chat:
      | who        | says  |
      | Kettle_Kat | hello |
      | Rookwood   | hello |
      | SubSam     | hello |
      | VipVera    | hello |
      | ModMina    | hello |
    Then Activity has:
      | line                             |
      | ModMina is back after 2 years    |
      | VipVera is back after a year     |
      | SubSam is back after 2 months    |
      | Rookwood is back after 8 weeks   |
      | Kettle_Kat is back after 4 weeks |

  @screen @viewers/regular-starting-settings
  Scenario Outline: Who is a regular to begin with, and a number that can't be (<number>)
    Given I have just installed ShowSteward
    When I open the Viewers page
    Then my settings are:
      | setting                           | is                 |
      | Tell me when a regular comes back | on                 |
      | How long away                     | after 4 weeks away |
      | Who is a regular                  | 5 streams          |
    When I type "<number>" in "Who is a regular"
    And I press the key "Tab"
    Then the page says "Write a number from 1 to 100."
    And ShowSteward isn't asked to do anything

    Examples:
      | number |
      | 0      |
      | 101    |
      | many   |

  @core @60/settings-saved
  Scenario: I decide who is a regular, and it is kept
    Given these people are on the Viewers page:
      | name       | streams chatted in |
      | Kettle_Kat | 3                  |
    When I set "Who is a regular" to "3"
    Then Kettle_Kat is under "Regulars only"
    When I set "Who is a regular" to "10"
    And I set "How long away" to "after 8 weeks away"
    And I turn off "Tell me when a regular comes back"
    And ShowSteward restarts
    Then my settings are:
      | setting                           | is                 |
      | Tell me when a regular comes back | off                |
      | How long away                     | after 8 weeks away |
      | Who is a regular                  | 10                 |
