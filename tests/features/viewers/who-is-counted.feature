Feature: ShowSteward counts who comes to my streams

  Background:
    Given I am signed in to Twitch

  @core @viewers/messages-while-offline
  Scenario: Messages count only while I am live, and a stream counts once
    Given I am not live
    And these people are on the Viewers page:
      | name       | last here  | streams | messages | watch time |
      | Kettle_Kat | 5 days ago | 8       | 12       | 60 minutes |
    When Kettle_Kat says "hello" in chat
    Then Kettle_Kat is on the Viewers page with:
      | what       | is         |
      | Last here  | Today      |
      | Messages   | 12         |
      | Watch time | 60 minutes |
    When my stream starts
    And Kettle_Kat says "my cat is called Biscuit" in chat
    Then Kettle_Kat is on the Viewers page with:
      | what     | is |
      | Streams  | 9  |
      | Messages | 13 |
    And "Biscuit" is nowhere in what ShowSteward keeps about Kettle_Kat
    When ShowSteward restarts
    And Kettle_Kat says "still here" in chat
    Then Kettle_Kat is on the Viewers page with:
      | what     | is |
      | Streams  | 9  |
      | Messages | 14 |

  @core @66/counted-live
  Scenario: Somebody who only watches is counted
    Given I am live
    And Rookwood is watching
    And VipVera is watching
    When 5 minutes of my stream are counted
    Then Rookwood is on the Viewers page with:
      | what       | is        |
      | Watch time | 5 minutes |
      | Messages   | 0         |
    And Rookwood is under "Never chatted"
    When Rookwood says "hello" in chat
    Then Rookwood is on the Viewers page with:
      | what     | is |
      | Messages | 1  |
    And Rookwood isn't under "Never chatted"
    When Twitch doesn't answer
    And Kettle_Kat says "hello" in chat
    And 5 minutes of my stream are counted
    Then Kettle_Kat is on the Viewers page with:
      | what       | is        |
      | Watch time | 5 minutes |
    And VipVera is on the Viewers page with:
      | what       | is        |
      | Watch time | 5 minutes |

  @core @viewers/who-is-never-counted
  Scenario: Bots and I are never in my list
    Given I am live
    When these people chat:
      | who         | says     |
      | Nightbot    | hello    |
      | ShowSteward | Welcome! |
      | MyChannel   | hello    |
      | Kettle_Kat  | hello    |
    Then only these people are on the Viewers page:
      | name       |
      | Kettle_Kat |

  @core @viewers/five-channels-kept
  Scenario Outline: The last five channels keep everyone (<number> others since)
    Given these people are on the Viewers page:
      | name       | your note    |
      | Kettle_Kat | Loves copper |
      | Rookwood   |              |
    When I sign in to <number> other channels, where people chat
    And I sign in to Twitch as "MyChannel"
    Then Kettle_Kat is on the Viewers page with:
      | what      | is           |
      | Your note | Loves copper |
    And Rookwood <is> on the Viewers page

    Examples:
      | number | is    |
      | 4      | is    |
      | 5      | isn't |

  @core @viewers/once-comers-forgotten
  Scenario: Somebody who came once is forgotten after a year
    Given these people are on the Viewers page:
      | name       | streams | last here     | your note    | roles  |
      | NewHere    | 1       | 13 months ago |              |        |
      | Kettle_Kat | 1       | 13 months ago | Loves copper |        |
      | SubSam     | 1       | 13 months ago |              | Friend |
      | Rookwood   | 9       | 13 months ago |              |        |
    When ShowSteward restarts
    Then only these people are on the Viewers page:
      | name       |
      | Kettle_Kat |
      | SubSam     |
      | Rookwood   |

  @core @viewers/very-long-list
  Scenario: When the list is full, the people I care about stay
    Given 19998 people are on the Viewers page
    And these people are on the Viewers page:
      | name       | streams | last here     | your note    |
      | Kettle_Kat | 1       | 10 months ago |              |
      | Rookwood   | 1       | 11 months ago | Loves copper |
    And I am live
    When NewHere says "hello" in chat
    Then NewHere is on the Viewers page
    And Rookwood is on the Viewers page
    And Kettle_Kat isn't on the Viewers page

  @by-hand @viewers/counted-on-real-twitch @to-build
  Scenario: A real viewer is counted on a real stream
    Given I am live
    And a friend is watching my stream on Twitch
    When my friend has watched for 10 minutes without typing
    Then my friend is on the Viewers page with their watch time and 0 messages
