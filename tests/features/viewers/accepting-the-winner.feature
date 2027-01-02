Feature: Accepting the winner or drawing again

  @core @viewers/giveaway-winner-answers
  Scenario: The winner answers, and I draw somebody else anyway
    Given "Giveaway" is in the layout on air
    And the giveaway "Elden Ring key" is running, with:
      | what        | is         |
      | Claim timer | 60 seconds |
    And these people are in the giveaway:
      | who        |
      | Kettle_Kat |
      | Rookwood   |
      | SubSam     |
    And chance picks "Kettle_Kat, Rookwood" for "the draw"
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat
    Then ShowSteward says "Kettle_Kat wins Elden Ring key! @Kettle_Kat, type anything in chat in the next 60 seconds." in chat
    And on stream, "Giveaway" has:
      | what      | is   |
      | Time left | 1:00 |
    When 18 seconds pass
    And Kettle_Kat says "omg me!" in chat
    And 60 seconds pass
    Then the giveaway "Elden Ring key" has:
      | what       | is               |
      | Winner     | Kettle_Kat       |
      | Answered   | after 18 seconds |
      | Their chat | omg me!          |
    When I press "Draw again"
    And the draw lands on Rookwood
    Then Activity has:
      | line                                                              |
      | Drew Rookwood from 2 in the draw, in place of Kettle_Kat · by you |
      | Drew again: Kettle_Kat was passed over · by you                   |
    When I press "Draw again"
    And the draw lands on SubSam
    Then Activity says "Drew again: Rookwood was passed over · by you"

  @core @85/claim-timer @viewers/giveaway-nobody-else
  Scenario: The winner doesn't answer, and nobody is drawn again by itself
    Given the giveaway "Elden Ring key" is running, with:
      | what        | is         |
      | Claim timer | 10 seconds |
    And Kettle_Kat and Rookwood are in the giveaway
    And chance picks "Kettle_Kat" for "the draw"
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat
    And 1 minute passes
    Then the giveaway "Elden Ring key" has:
      | what     | is         |
      | Winner   | Kettle_Kat |
      | Answered | no         |
    When I press "Draw again"
    And the draw lands
    Then Activity says "Drew again: Kettle_Kat didn't answer · by you"
    And Rookwood is drawn
    When I press "Draw again"
    Then I am told "Nobody left to draw."
    When I press "Open again"
    Then I am told "A winner has been drawn, so entries can't open again."
    When 10 seconds pass
    And I press "Accept the winner"
    Then Rookwood won the giveaway "Elden Ring key"

  @core @viewers/giveaway-redraw-all-left
  Scenario: Drawing again when everybody else has left chat
    Given the giveaway "Elden Ring key" is running, with:
      | what                              | is         |
      | Claim timer                       | 10 seconds |
      | Must still be in chat at the draw | on         |
    And Kettle_Kat and Rookwood are in the giveaway
    When Rookwood leaves my chat
    And I press "Draw a winner"
    And the draw lands
    And 10 seconds pass
    And I press "Draw again"
    Then I am told "Nobody left to draw."
    And the giveaway "Elden Ring key" has:
      | what     | is         |
      | Winner   | Kettle_Kat |
      | Answered | no         |

  @core @85/three-winners @viewers/giveaway-next-winner-waits
  Scenario: Three winners, one at a time, and stopping at two
    Given the giveaway "Elden Ring key" is running, with:
      | what                      | is            |
      | How many                  | 3             |
      | How the winners are drawn | One at a time |
    And Kettle_Kat and Rookwood are in the giveaway
    And chance picks "Kettle_Kat" for "the draw"
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat
    And I press "Draw a winner"
    Then I am told "Accept Kettle_Kat or draw again first."
    When I press "Accept the winner"
    And I press "Draw another"
    And the draw lands
    Then Rookwood is drawn
    When I press "Accept the winner"
    And I press "End with 2"
    Then the giveaway "Elden Ring key" is over
    And the giveaway history has:
      | Prize          | Winners              |
      | Elden Ring key | Kettle_Kat, Rookwood |

  @core @viewers/giveaway-all-at-once
  Scenario: Three winners, all at once
    Given the giveaway "Elden Ring key" is running, with:
      | what                      | is          |
      | How many                  | 3           |
      | How the winners are drawn | All at once |
    And these people are in the giveaway:
      | who        |
      | Kettle_Kat |
      | Rookwood   |
      | SubSam     |
      | VipVera    |
    And chance picks "Kettle_Kat, Rookwood, SubSam" for "the draw"
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat, Rookwood and SubSam
    Then these people are drawn:
      | place | who        |
      | 1     | Kettle_Kat |
      | 2     | Rookwood   |
      | 3     | SubSam     |
    When I press "Draw again for Rookwood"
    And the draw lands
    Then these people are drawn:
      | place | who        |
      | 1     | Kettle_Kat |
      | 2     | VipVera    |
      | 3     | SubSam     |
    When I press "Accept all 3"
    Then the giveaway "Elden Ring key" is over
    And the giveaway history has:
      | Prize          | Winners                     |
      | Elden Ring key | Kettle_Kat, VipVera, SubSam |

  @screen @viewers/giveaway-winner-facts
  Scenario: What I see about the winner, in time and out of time
    Given the Giveaway panel is on my dashboard
    And Kettle_Kat followed me 9 months ago
    When the giveaway "Elden Ring key" is running, with:
      | what          | is         |
      | Claim timer   | 10 seconds |
      | Winner        | Kettle_Kat |
      | Account age   | 3 years    |
      | Still in chat | yes        |
    Then the Giveaway panel says:
      | words              |
      | In chat            |
      | Follows · 9 months |
      | Account · 3 years  |
      | 0:10               |
    And I can press:
      | button     |
      | Accept     |
      | Draw again |
      | Their card |
    When 10 seconds pass
    Then the Giveaway panel says:
      | words                             |
      | No word in chat in 10 seconds     |
      | Nothing happens until you choose. |
    And I can press:
      | button        |
      | Accept anyway |
      | Draw again    |
    When the giveaway "Elden Ring key" is running, with:
      | what          | is         |
      | Winner        | Kettle_Kat |
      | Still in chat | unknown    |
    Then the Giveaway panel says "Nobody was left out for being away"
