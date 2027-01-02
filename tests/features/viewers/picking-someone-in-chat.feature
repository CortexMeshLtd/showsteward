Feature: Picking someone in chat now

  @screen @viewers/giveaway-pick-form @viewers/giveaway-pick-count
  Scenario Outline: What it asks before picking
    Given the Giveaway panel is on my dashboard
    And 143 people are in my chat
    When I open the <place>
    And I press "Pick someone in chat now"
    Then "Followers only" is on
    And "Watched at least 10 minutes" is off
    And "Prize" is empty
    And the Giveaway panel says:
      | words                                                                                     |
      | Optional, for chat and History                                                            |
      | 143 in your chat now                                                                      |
      | How many of them follow you isn't shown: Twitch would have to be asked about each person. |

    Examples:
      | place          |
      | Giveaways page |
      | dashboard      |

  @core @85/pick-someone-now
  Scenario Outline: Only those I ask for can be picked
    Given I am live
    And these people are in my chat:
      | who            | follows me | has watched for |
      | Kettle_Kat     | yes        | 10 minutes      |
      | Rookwood       | no         | 10 minutes      |
      | SubSam         | yes        | 5 minutes       |
      | Nightbot       | yes        | 10 minutes      |
      | my own account | no         | 10 minutes      |
    And "Followers only" is <followers>
    And "Watched at least 10 minutes" is <watched>
    When someone in chat is picked 40 times
    Then only these people are ever drawn: "<drawn>"

    Examples:
      | followers | watched | drawn                        |
      | off       | off     | Kettle_Kat, Rookwood, SubSam |
      | on        | off     | Kettle_Kat, SubSam           |
      | off       | on      | Kettle_Kat, Rookwood         |

  @core @viewers/giveaway-pick-history
  Scenario: The one I picked is in History
    Given these people are in my chat:
      | who            | follows me |
      | Kettle_Kat     | yes        |
      | Nightbot       | yes        |
      | my own account | no         |
    When I press "Pick someone in chat now"
    And the draw lands
    Then the giveaway "Picked from chat" has:
      | what        | is         |
      | Winner      | Kettle_Kat |
      | In the draw | 1          |
    When I press "Accept the winner"
    Then the giveaway history has:
      | Prize            | Winners    |
      | Picked from chat | Kettle_Kat |

  @core @viewers/giveaway-pick-refused
  Scenario Outline: When I can't pick someone
    Given <state>
    When I press "Pick someone in chat now"
    Then I am told "<why>"
    And nobody is drawn

    Examples:
      | state                                   | why                                                           |
      | Twitch doesn't answer who is in my chat | Twitch didn't say who is in your chat. Try again in a moment. |
      | a Coins raffle is open                  | A Coins raffle is running. Pick someone once it has ended.    |
      | I am not signed in to Twitch            | Connect Twitch first: there is no channel signed in.          |
