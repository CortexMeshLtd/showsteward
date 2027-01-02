Feature: Drawing a winner

  @core @85/card-and-draw-in-obs @viewers/giveaway-draw-closes-entries
  Scenario: The winner shows on stream, on my dashboard and in chat at the same moment
    Given "Giveaway" is in the layout on air
    And I have the giveaway "Elden Ring key"
    And chance picks "Kettle_Kat" for "the draw"
    When I run the giveaway "Elden Ring key"
    And 11 people say "!join" in chat
    And Kettle_Kat says "!join" in chat
    Then on stream, "Giveaway" has:
      | what         | is             |
      | Prize        | Elden Ring key |
      | How to enter | !join          |
      | Entered      | 12             |
      | Last in      | Kettle_Kat     |
      | Time left    | 5:00           |
    When I press "Draw a winner"
    And I press "Draw a winner"
    And 4 seconds pass
    Then the giveaway "Elden Ring key" is closed
    And on stream, "Giveaway" is shuffling the names
    And nobody is drawn
    When the draw lands on Kettle_Kat
    Then on stream, "Giveaway" has:
      | what   | is         |
      | Winner | Kettle_Kat |
    And the giveaway "Elden Ring key" has:
      | what        | is         |
      | Winner      | Kettle_Kat |
      | In the draw | 12         |
    And ShowSteward says "Kettle_Kat wins Elden Ring key!" in chat
    And Activity says "Drew Kettle_Kat from 12 in the draw · by you"

  @core @viewers/giveaway-winner-stays
  Scenario Outline: The winner stays on the card for a while
    Given "Giveaway" is in the layout on air
    And "How long the winner stays" is set to "<seconds> seconds"
    And the giveaway "Elden Ring key" is running, with:
      | what   | is         |
      | Winner | Kettle_Kat |
    When I press "Accept the winner"
    And <before> seconds pass
    Then on stream, "Giveaway" has:
      | what   | is         |
      | Winner | Kettle_Kat |
    When 1 second passes
    Then on stream, "Giveaway" isn't showing

    Examples:
      | seconds | before |
      | 5       | 4      |
      | 15      | 14     |
      | 30      | 29     |

  @core @viewers/giveaway-draw-nobody
  Scenario: No card on stream, nobody in, and then everybody gone from chat
    Given "Giveaway" isn't in the layout on air
    And I have the giveaway "Elden Ring key"
    When I run the giveaway "Elden Ring key"
    Then the giveaway "Elden Ring key" is open
    And nothing shows on stream
    When I press "Draw a winner"
    Then I am told "Nobody left to draw."
    And the giveaway "Elden Ring key" is closed
    When I press "Open again"
    And Kettle_Kat says "!join" in chat
    And Kettle_Kat leaves my chat
    And I press "Draw a winner"
    Then I am told "Nobody left to draw."
    And the giveaway "Elden Ring key" is closed
    And nobody is drawn

  @core @85/still-in-chat
  Scenario Outline: Whether somebody who has left chat can be drawn
    Given the giveaway "Elden Ring key" is running, with:
      | what                              | is     |
      | Must still be in chat at the draw | <must> |
    And Kettle_Kat and Rookwood are in the giveaway
    And <state>
    And chance picks "<drawn>" for "the draw"
    When I press "Draw a winner"
    And the draw lands
    Then <drawn> is drawn
    And the giveaway "Elden Ring key" has:
      | what          | is      |
      | In the draw   | <draw>  |
      | Still in chat | <still> |

    Examples:
      | must | state                                   | draw | still   | drawn      |
      | on   | Rookwood isn't in my chat               | 1    | 1       | Kettle_Kat |
      | off  | Rookwood isn't in my chat               | 2    | unknown | Rookwood   |
      | on   | Twitch doesn't answer who is in my chat | 2    | unknown | Rookwood   |

  @core @viewers/giveaway-equal-chance
  Scenario: Nobody has a better chance
    Given Kettle_Kat and SubSam are in the giveaway
    When the giveaway is drawn 40 times
    Then each of them has won

  @core @85/names-on-the-wheel
  Scenario: The names on the wheel
    Given "Wheel" is in the layout on air
    And "Giveaway" is in the layout on air
    And chance picks "Kettle_Kat" for "the draw"
    And the giveaway "Elden Ring key" is running, with:
      | what        | is                     |
      | At the draw | The names on the wheel |
      | Entered     | 12                     |
    When I press "Draw a winner"
    Then on stream, "Wheel" has:
      | what   | is                    |
      | Slices | 12, one for each name |
    When 6 seconds pass
    Then on stream, "Wheel" has:
      | what      | is              |
      | Who       | Giveaway winner |
      | Landed on | Kettle_Kat      |
    And nobody is drawn
    When the draw lands on Kettle_Kat
    Then on stream, "Giveaway" has:
      | what   | is         |
      | Winner | Kettle_Kat |
    And on stream, "Wheel" isn't showing

  @core @viewers/giveaway-card-instead-of-wheel
  Scenario Outline: The card shows the winner when the wheel can't
    Given "Giveaway" is in the layout on air
    And "Wheel" <in> in the layout on air
    And chance picks "Kettle_Kat" for "the draw"
    And the giveaway "Elden Ring key" is running, with:
      | what        | is                     |
      | At the draw | The names on the wheel |
      | Entered     | <entered>              |
    When I press "Draw a winner"
    Then on stream, "Giveaway" is shuffling the names
    And on stream, "Wheel" isn't showing
    When the draw lands on Kettle_Kat
    Then on stream, "Giveaway" has:
      | what   | is         |
      | Winner | Kettle_Kat |

    Examples:
      | in    | entered |
      | is    | 51      |
      | isn't | 12      |

  @screen @viewers/giveaway-wheel-not-possible
  Scenario Outline: When the names can't go on the wheel
    Given the Giveaway panel is on my dashboard
    And "Wheel" <in> in the layout on air
    When the giveaway "Elden Ring key" is running, with:
      | what    | is        |
      | Entries | closed    |
      | Entered | <entered> |
    Then I can't turn on "Names on the wheel", as "For 50 or fewer. The card shows the winner: <why>."

    Examples:
      | in    | entered | why                            |
      | is    | 51      | more than 50 are in the draw   |
      | isn't | 12      | the layout on air has no Wheel |

  @core @viewers/giveaway-cancelled-on-the-wheel
  Scenario: Cancelling while the names are spinning names nobody
    Given "Wheel" is in the layout on air
    And the giveaway "Elden Ring key" is running, with:
      | what        | is                     |
      | At the draw | The names on the wheel |
      | Entered     | 12                     |
    When I press "Draw a winner"
    And 3 seconds pass
    And I press "Cancel the giveaway"
    Then nothing shows on stream
    When 1 minute passes
    Then nobody is drawn
